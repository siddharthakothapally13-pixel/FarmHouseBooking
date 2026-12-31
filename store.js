const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

process.umask(0o077);
const dir = path.resolve(process.env.BOOKING_DIR || path.join(__dirname, "private"));
const file = path.join(dir, "requests.sqlite");
const keyFile = path.join(dir, "local.key");
const production = process.env.NODE_ENV === "production";
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

function getKey() {
    const hex = process.env.BOOKING_KEY;
    if (hex !== undefined) {
        if (!/^[a-f0-9]{64}$/i.test(hex)) throw Error("BOOKING_KEY must contain 64 hex characters.");
        return Buffer.from(hex, "hex");
    }
    if (production) throw Error("Set BOOKING_KEY in production.");
    if (!fs.existsSync(file) && !fs.existsSync(keyFile)) {
        fs.writeFileSync(keyFile, crypto.randomBytes(32), { flag: "wx", mode: 0o600 });
    }
    return fs.readFileSync(keyFile);
}

const key = getKey();
const db = new DatabaseSync(file);
db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, verifier BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS bookings (
        id TEXT PRIMARY KEY, stay TEXT NOT NULL, arrival TEXT NOT NULL, departure TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','declined','cancelled')),
        created TEXT NOT NULL, details BLOB NOT NULL, CHECK(arrival < departure)
    );
    CREATE INDEX IF NOT EXISTS calendar ON bookings(stay,status,arrival,departure);
`);

function seal(id, value) {
    const nonce = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(Buffer.from(id));
    const body = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), body]);
}

function open(id, bytes) {
    const cipher = crypto.createDecipheriv("aes-256-gcm", key, bytes.slice(0, 12));
    cipher.setAAD(Buffer.from(id));
    cipher.setAuthTag(bytes.slice(12, 28));
    return JSON.parse(Buffer.concat([cipher.update(bytes.slice(28)), cipher.final()]).toString());
}

// Refuse to mix different encryption keys in the same database.
db.prepare("INSERT OR IGNORE INTO settings VALUES (1, ?)").run(seal("key-check", "ready"));
open("key-check", db.prepare("SELECT verifier FROM settings WHERE id=1").get().verifier);

function transaction(work) {
    db.exec("BEGIN IMMEDIATE");
    try {
        const result = work();
        db.exec("COMMIT");
        return result;
    } catch (error) {
        db.exec("ROLLBACK");
        throw error;
    }
}

db.exec(`CREATE TABLE IF NOT EXISTS holds (
    token TEXT PRIMARY KEY, stay TEXT, arrival TEXT, departure TEXT, expires_at TEXT
)`);
const nowISO = () => new Date().toISOString();
const deadline = created => new Date(Date.parse(created) + 86400000).toISOString();
function occupied(stay, arrival, departure, ignoreId = "", token = "") {
    const now = nowISO();
    return db.prepare(`SELECT 1 FROM bookings WHERE id<>? AND
        (status='confirmed' OR (status='pending' AND created>?))
        AND stay=? AND arrival < ? AND departure > ?
        UNION ALL SELECT 1 FROM holds WHERE token<>? AND expires_at>?
        AND stay=? AND arrival < ? AND departure > ? LIMIT 1`)
        .get(ignoreId,new Date(Date.now()-86400000).toISOString(),stay,departure,arrival,
             token,now,stay,departure,arrival);
}
function hold({stay,checkIn,checkOut}) {
    return transaction(() => {
        db.prepare("DELETE FROM holds WHERE expires_at<=?").run(nowISO());
        if (occupied(stay.title,checkIn,checkOut)) return null;
        const token = crypto.randomUUID();
        const expiresAt = new Date(Date.now()+600000).toISOString();
        db.prepare("INSERT INTO holds VALUES(?,?,?,?,?)").run(token,stay.title,checkIn,checkOut,expiresAt);
        return {token,expiresAt,serverTime:nowISO()};
    });
}
function release(token) {
    db.prepare("DELETE FROM holds WHERE token=?").run(token);
}
function activeHolds() {
    return db.prepare("SELECT stay,arrival,departure,expires_at FROM holds WHERE expires_at>?").all(nowISO());
}

function submit({ stayType, checkIn, checkOut, ...details }, token = "") {
    return transaction(() => {
        if (token && !db.prepare(`SELECT 1 FROM holds WHERE token=? AND stay=? AND arrival=? AND departure=? AND expires_at>?`)
            .get(token,stayType,checkIn,checkOut,nowISO())) return null;
        if (occupied(stayType, checkIn, checkOut, "", token)) return null;
        if (token) release(token);
        const created = nowISO();
        const id = "MH-" + crypto.randomUUID();
        db.prepare(`INSERT INTO bookings(id,stay,arrival,departure,created,details)
            VALUES(?,?,?,?,?,?)`).run(id, stayType, checkIn, checkOut,
                created, seal(id, details));
        return { id, status: "pending", expiresAt:deadline(created) };
    });
}

function change(id, action) {
    return transaction(() => {
        const row = db.prepare("SELECT * FROM bookings WHERE id=?").get(id);
        if (!row) throw Error("Unknown reference.");
        if (row.status === "pending" && deadline(row.created) <= nowISO()) throw Error("Request expired.");
        const next = { confirm: "confirmed", decline: "declined", cancel: "cancelled" }[action];
        if (row.status !== (action === "cancel" ? "confirmed" : "pending")) {
            throw Error("This action is unavailable for the current status.");
        }
        if (action === "confirm" && occupied(row.stay, row.arrival, row.departure, row.id)) {
            throw Error("Dates already confirmed for another guest.");
        }
        db.prepare("UPDATE bookings SET status=? WHERE id=?").run(next, id);
        return next;
    });
}

function list() {
    return db.prepare("SELECT * FROM bookings ORDER BY created DESC").all()
         .map(({ details, ...row }) => {
            if (row.status === "pending") {
                row.expires_at = deadline(row.created);
                if (row.expires_at <= nowISO()) row.status = "expired";
            }
            return { ...row, ...open(row.id, details) };
        });
}

module.exports = { submit, occupied, list, change, hold, release, activeHolds };
if (require.main === module) {
    const [, , action, id] = process.argv;
    try {
        if (action === "list") {
            console.table(list().map(({id,stay,arrival,departure,status}) => ({id,stay,arrival,departure,status})));
        } else if (action === "show") {
            const row = db.prepare("SELECT * FROM bookings WHERE id=?").get(id);
            if (!row) throw Error("Unknown reference.");
            const { details, ...info } = row;
            console.log(JSON.stringify({ ...info, ...open(id, details) }, null, 2));
        } else if (["confirm", "decline", "cancel"].includes(action) && id) {
            console.log(change(id, action));
        } else {
            throw Error("Use list or show|confirm|decline|cancel MH-reference");
        }
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    } finally {
        db.close();
    }
}
