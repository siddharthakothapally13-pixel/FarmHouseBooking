// Prints a one-time SQL statement with only a digest, never the booking key.
const { createHmac, createHash } = require("node:crypto");
const { BOOKING_KEY, OWNER_EMAIL } = process.env;
if (!/^[0-9a-f]{64}$/i.test(BOOKING_KEY || "") || !/^[a-z0-9._+-]+@[a-z0-9.-]+$/i.test(OWNER_EMAIL || "")) {
    throw Error("Set BOOKING_KEY and OWNER_EMAIL.");
}
const token = createHmac("sha256", Buffer.from(BOOKING_KEY, "hex")).update("gateway").digest("hex");
const digest = createHash("sha256").update(token).digest("hex");
console.log(`insert into private.gateway(key_digest,owner_email) values ('${digest}','${OWNER_EMAIL.toLowerCase()}');`);
