const encoder = new TextEncoder();
const crcTable = Uint32Array.from({length:256}, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function bytes(size, entries) {
  const output = new Uint8Array(size);
  const view = new DataView(output.buffer);
  for (const [offset, value, width] of entries) {
    if (width === 2) view.setUint16(offset, value, true);
    else view.setUint32(offset, value, true);
  }
  return output;
}

function zip(files) {
  const localParts = [], directoryParts = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const checksum = crc32(file.data);
    const local = bytes(30, [[0,0x04034b50,4],[4,20,2],[6,0x0800,2],[8,0,2],
      [10,0,2],[12,0x21,2],[14,checksum,4],[18,file.data.length,4],
      [22,file.data.length,4],[26,name.length,2],[28,0,2]]);
    localParts.push(local, name, file.data);
    const directory = bytes(46, [[0,0x02014b50,4],[4,20,2],[6,20,2],[8,0x0800,2],
      [10,0,2],[12,0,2],[14,0x21,2],[16,checksum,4],[20,file.data.length,4],
      [24,file.data.length,4],[28,name.length,2],[30,0,2],[32,0,2],[34,0,2],
      [36,0,2],[38,0,4],[42,offset,4]]);
    directoryParts.push(directory, name);
    offset += local.length + name.length + file.data.length;
  }
  const directorySize = directoryParts.reduce((total, part) => total + part.length, 0);
  const end = bytes(22, [[0,0x06054b50,4],[4,0,2],[6,0,2],[8,files.length,2],
    [10,files.length,2],[12,directorySize,4],[16,offset,4],[20,0,2]]);
  return new Blob([...localParts, ...directoryParts, end], {type:'application/zip'});
}

function safeName(value) {
  return value.normalize('NFKC').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim().slice(0, 90) || 'photo';
}

export async function downloadPhotoArchive(photos, title) {
  const files = await Promise.all(photos.map(async (photo, index) => {
    const response = await fetch(photo.src);
    if (!response.ok) throw new Error('A photo could not be downloaded. Please try again.');
    const mime = response.headers.get('content-type')?.split(';')[0].toLowerCase();
    const extensions = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'};
    const extension = extensions[mime] || 'jpg';
    const caption = safeName(photo.caption || 'photo-' + (index + 1));
    return {name:String(index + 1).padStart(2, '0') + '-' + caption + '.' + extension,
      data:new Uint8Array(await response.arrayBuffer())};
  }));
  const archive = zip(files);
  const url = URL.createObjectURL(archive);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName(title) + '.zip';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
