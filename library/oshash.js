'use strict';
// OSHASH come Stash (e python/videohash.py): dimensione del file + somma delle
// parole a 64 bit little-endian dei primi e degli ultimi 64 KB, modulo 2^64.
// Testa e coda vengono concatenate prima di leggere le parole: per file più
// corti di 64 KB, o non multipli di 8, una parola può stare a cavallo.
const fs = require('fs');

const CHUNK = 64 * 1024;
const MASK = (1n << 64n) - 1n;

function _sum(buf, size) {
  const count = Math.floor(buf.length / 8);
  let total = BigInt(size);
  for (let i = 0; i < count; i++) total = (total + buf.readBigUInt64LE(i * 8)) & MASK;
  return total.toString(16).padStart(16, '0');
}

async function oshash(filePath, size) {
  if (size == null) size = (await fs.promises.stat(filePath)).size;
  const n = Math.min(CHUNK, size);
  if (n <= 0) return null;
  const fh = await fs.promises.open(filePath, 'r');
  try {
    const head = Buffer.alloc(n);
    const tail = Buffer.alloc(n);
    await fh.read(head, 0, n, 0);
    await fh.read(tail, 0, n, size - n);
    return _sum(Buffer.concat([head, tail]), size);
  } finally {
    await fh.close();
  }
}

module.exports = { oshash, CHUNK };
