export type Logo = { data: Uint8Array; extension: "png" | "jpg"; width: number; height: number };

/** Width and height from the file itself. */
export function readLogo(data: Uint8Array): Logo | null {
  const b = data;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (b.length > 24 && view.getUint32(0) === 0x89504e47)
    return { data, extension: "png", width: view.getUint32(16), height: view.getUint32(20) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8)
    for (let i = 2; i + 9 < b.length && b[i] === 0xff; i += 2 + view.getUint16(i + 2))
      if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(b[i + 1]))
        return {
          data,
          extension: "jpg",
          height: view.getUint16(i + 5),
          width: view.getUint16(i + 7),
        };
  return null;
}
