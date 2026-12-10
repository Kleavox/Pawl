import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { crc32 } from "node:zlib";

import { chromium } from "@playwright/test";

const SIZES = [120, 192, 512];
const IHDR_END = 33;
const target = new URL("../vite-config/", import.meta.url);
const svg = readFileSync(new URL("favicon.svg", target));
const stamp = Buffer.from(
  `Source\0${createHash("sha256").update(svg).digest("hex")}`,
);

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const check = Buffer.alloc(4);
  check.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, check]);
}

const browser = await chromium.launch();
try {
  for (const size of SIZES) {
    const page = await browser.newPage({
      viewport: { width: size, height: size },
    });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}img{display:block}</style><img src="data:image/svg+xml;base64,${svg.toString("base64")}" width="${size}" height="${size}">`,
    );
    await page.locator("img").evaluate((image) => image.decode());
    const png = await page.screenshot({ omitBackground: true });
    await page.close();
    writeFileSync(
      new URL(`icon-${size}.png`, target),
      Buffer.concat([
        png.subarray(0, IHDR_END),
        chunk("tEXt", stamp),
        png.subarray(IHDR_END),
      ]),
    );
  }
} finally {
  await browser.close();
}
