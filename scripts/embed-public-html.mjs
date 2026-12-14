import {readFileSync,writeFileSync} from "node:fs";
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
writeFileSync(new URL("../public-html.js",import.meta.url),"// Generated from index.html; do not edit directly.\nexport default "+JSON.stringify(html)+";\n");
