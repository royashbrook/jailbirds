import { readFileSync } from "node:fs";
import { test, expect } from "./fixtures.js";

// a shared link unfurls with a picture: the built page head carries the eight share tags once each, one
// tag to a line, the card image ships byte for byte, and it stays out of the offline shell (the game never
// shows it, only link previews fetch it)
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url));
const HOST = "https://jailbirds.royashbrook.com";
const SHARE = {
  "og:title": "jailbirds",
  "og:description": "be the warden of a little jail full of cartoon birds. feed them, collect money, unlock more.",
  "og:url": `${HOST}/`,
  "og:type": "website",
  "og:image": `${HOST}/og.png`,
  "og:image:width": "1280",
  "og:image:height": "640",
  "twitter:card": "summary_large_image",
};

test("the built page carries each share tag once, on its own line, with its value", () => {
  const html = read("dist/index.html").toString("utf8");
  const head = html.slice(html.indexOf("<head>"), html.indexOf("</head>"));
  const tags = head
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /\b(?:property|name)="(?:og|twitter):/.test(line))
    .map((line) => ({
      whole: /^<meta\b[^<>]*>$/.test(line),
      key: line.match(/\b(?:property|name)="([^"]*)"/)[1],
      content: line.match(/\bcontent="([^"]*)"/)?.[1],
    }));
  for (const [key, content] of Object.entries(SHARE))
    expect(tags.filter((t) => t.key === key), key).toEqual([{ whole: true, key, content }]);
  expect(tags.length).toBe(Object.keys(SHARE).length);
});

test("the card image ships as it is, and stays out of the offline shell", () => {
  expect(read("dist/og.png").equals(read("public/og.png"))).toBe(true);
  const worker = read("dist/sw.js").toString("utf8");
  const shell = JSON.parse(JSON.parse(worker.match(/JSON\.parse\(("\[(?:[^"\\]|\\.)*\]")\)/)[1]));
  expect(shell).toContain("/icon-192.png");
  expect(shell).not.toContain("/og.png");
});
