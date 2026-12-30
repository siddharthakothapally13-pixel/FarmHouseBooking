const fs = require("node:fs");
const path = require("node:path");
const out = path.join(__dirname, "dist");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
for (const name of ["Home", "About", "Gallery", "BookNow", "Images", "Reviews", "Owner", "shared.css", "index.html"]) {
    fs.cpSync(path.join(__dirname, name), path.join(out, name), {
        recursive: true,
        filter: file => fs.statSync(file).isDirectory() || /\.(html|js|css|jpg)$/.test(file)
    });
}
