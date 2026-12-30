// Ephemeral local credentials stay in this terminal and expire when the server stops.
const { randomBytes } = require("node:crypto");
if (process.env.NODE_ENV === "production") throw Error("Use npm start for production.");
process.env.OWNER_EMAIL = "owner@meadow.local";
process.env.OWNER_PASSWORD = randomBytes(18).toString("base64url");
console.log("Local dashboard only · open /owner");
console.log("Email:", process.env.OWNER_EMAIL);
console.log("Temporary password:", process.env.OWNER_PASSWORD);
require("./server");
