#!/usr/bin/env node
/**
 * Ruby Marshal (.rxdata) 파서 for RPG Maker XP Map 데이터
 * 
 * RPG::Map 객체에서 타일 데이터를 추출합니다.
 * 출력: JSON 형태의 맵 정보 (크기, 타일셋ID, 3레이어 타일 배열)
 */

const fs = require('fs');
const path = require('path');

// ── Ruby Marshal 상수 ──
const MARSHAL_MAJOR = 4;
const MARSHAL_MINOR = 8;

const TYPE_NIL       = 0x30; // '0'
const TYPE_TRUE      = 0x54; // 'T'
const TYPE_FALSE     = 0x46; // 'F'
const TYPE_FIXNUM    = 0x69; // 'i'
const TYPE_STRING    = 0x22; // '"'
const TYPE_SYMBOL    = 0x3A; // ':'
const TYPE_SYMLINK   = 0x3B; // ';'
const TYPE_OBJECT    = 0x6F; // 'o'
const TYPE_ARRAY     = 0x5B; // '['
const TYPE_HASH      = 0x7B; // '{'
const TYPE_IVAR      = 0x49; // 'I'
const TYPE_USERDEF   = 0x75; // 'u'
const TYPE_FLOAT     = 0x66; // 'f'
const TYPE_LINK      = 0x40; // '@'
const TYPE_BIGNUM    = 0x6C; // 'l'

class MarshalReader {
  constructor(buffer) {
    this.buf = buffer;
    this.pos = 0;
    this.symbols = [];
    this.objects = [];
  }

  readByte() {
    return this.buf[this.pos++];
  }

  readBytes(n) {
    const slice = this.buf.slice(this.pos, this.pos + n);
    this.pos += n;
    return slice;
  }

  // Ruby Marshal의 특수 정수 인코딩
  readFixnum() {
    let c = this.buf[this.pos++];
    if (c === 0) return 0;
    
    // signed byte
    if (c > 127) c -= 256;
    
    if (c > 0) {
      if (c <= 4) {
        // c bytes, little-endian positive
        let val = 0;
        for (let i = 0; i < c; i++) {
          val |= this.buf[this.pos++] << (8 * i);
        }
        return val;
      }
      return c - 5;
    } else {
      if (c >= -4) {
        // |c| bytes, little-endian negative
        const len = -c;
        let val = -1; // start with all 1s
        for (let i = 0; i < len; i++) {
          val &= ~(0xFF << (8 * i));
          val |= this.buf[this.pos++] << (8 * i);
        }
        return val;
      }
      return c + 5;
    }
  }

  readSymbol() {
    const len = this.readFixnum();
    const name = this.readBytes(len).toString('ascii');
    this.symbols.push(name);
    return name;
  }

  readSymlink() {
    const idx = this.readFixnum();
    return this.symbols[idx];
  }

  readString() {
    const len = this.readFixnum();
    return this.readBytes(len).toString('utf8');
  }

  read() {
    const type = this.readByte();
    
    switch (type) {
      case TYPE_NIL:
        return null;
      
      case TYPE_TRUE:
        return true;
      
      case TYPE_FALSE:
        return false;
      
      case TYPE_FIXNUM:
        return this.readFixnum();
      
      case TYPE_FLOAT: {
        const str = this.readString();
        return parseFloat(str);
      }
      
      case TYPE_STRING: {
        const str = this.readString();
        const obj = { __type: 'String', value: str };
        this.objects.push(obj);
        return obj;
      }
      
      case TYPE_SYMBOL:
        return this.readSymbol();
      
      case TYPE_SYMLINK:
        return this.readSymlink();
      
      case TYPE_ARRAY: {
        const len = this.readFixnum();
        const arr = [];
        this.objects.push(arr);
        for (let i = 0; i < len; i++) {
          arr.push(this.read());
        }
        return arr;
      }
      
      case TYPE_HASH: {
        const len = this.readFixnum();
        const hash = {};
        this.objects.push(hash);
        for (let i = 0; i < len; i++) {
          const key = this.read();
          const val = this.read();
          hash[String(key)] = val;
        }
        return hash;
      }
      
      case TYPE_OBJECT: {
        const className = this.read(); // symbol
        const numIvars = this.readFixnum();
        const obj = { __class: className };
        this.objects.push(obj);
        for (let i = 0; i < numIvars; i++) {
          const key = this.read(); // symbol (e.g. @width)
          const val = this.read();
          obj[key] = val;
        }
        return obj;
      }
      
      case TYPE_USERDEF: {
        // 'u' ClassName data
        const className = this.read(); // symbol
        const dataLen = this.readFixnum();
        const data = this.readBytes(dataLen);
        const obj = { __class: className, __data: data };
        this.objects.push(obj);
        return obj;
      }
      
      case TYPE_IVAR: {
        // Instance variables wrapper (often wraps String with encoding)
        const inner = this.read();
        const numIvars = this.readFixnum();
        for (let i = 0; i < numIvars; i++) {
          const key = this.read();
          const val = this.read();
          if (inner && typeof inner === 'object') {
            inner[key] = val;
          }
        }
        return inner;
      }
      
      case TYPE_LINK: {
        const idx = this.readFixnum();
        return this.objects[idx];
      }
      
      case TYPE_BIGNUM: {
        const sign = this.readByte(); // '+' or '-'
        const len = this.readFixnum(); // number of 16-bit words
        let val = 0n;
        for (let i = 0; i < len * 2; i++) {
          val |= BigInt(this.buf[this.pos++]) << BigInt(8 * i);
        }
        if (sign === 0x2D) val = -val; // '-'
        return Number(val);
      }
      
      default:
        throw new Error(`Unknown Marshal type: 0x${type.toString(16)} at pos ${this.pos - 1}`);
    }
  }

  parse() {
    const major = this.readByte();
    const minor = this.readByte();
    if (major !== MARSHAL_MAJOR || minor !== MARSHAL_MINOR) {
      throw new Error(`Unsupported Marshal version: ${major}.${minor}`);
    }
    return this.read();
  }
}

// ── RPG::Table 파서 (RPG Maker의 다차원 배열) ──
function parseTable(data) {
  // Table format: dim(4) xsize(4) ysize(4) zsize(4) totalSize(4) data(int16[])
  if (!Buffer.isBuffer(data)) return null;
  
  const dim = data.readInt32LE(0);
  const xsize = data.readInt32LE(4);
  const ysize = data.readInt32LE(8);
  const zsize = data.readInt32LE(12);
  const totalSize = data.readInt32LE(16);
  
  const tiles = [];
  for (let i = 0; i < totalSize; i++) {
    tiles.push(data.readInt16LE(20 + i * 2));
  }
  
  return { dim, xsize, ysize, zsize, tiles };
}

// ── 메인: 모든 맵 파싱 ──
function parseAllMaps(dataDir) {
  const results = [];
  
  // MapInfos.rxdata 파싱 (맵 이름 정보)
  let mapNames = {};
  const mapInfosPath = path.join(dataDir, 'MapInfos.rxdata');
  if (fs.existsSync(mapInfosPath)) {
    try {
      const buf = fs.readFileSync(mapInfosPath);
      const reader = new MarshalReader(buf);
      const infos = reader.parse();
      for (const [id, info] of Object.entries(infos)) {
        if (info && info['@name']) {
          const name = info['@name'];
          mapNames[id] = typeof name === 'object' ? name.value : String(name);
        }
      }
    } catch (e) {
      console.error('MapInfos parse error:', e.message);
    }
  }
  
  // 각 Map 파일 파싱
  const files = fs.readdirSync(dataDir).filter(f => /^Map\d+\.rxdata$/i.test(f)).sort();
  
  for (const file of files) {
    const mapId = parseInt(file.match(/\d+/)[0]);
    const filePath = path.join(dataDir, file);
    
    try {
      const buf = fs.readFileSync(filePath);
      const reader = new MarshalReader(buf);
      const map = reader.parse();
      
      if (!map || map.__class !== 'RPG::Map') {
        console.warn(`${file}: Not RPG::Map, skipping`);
        continue;
      }
      
      const width = map['@width'] || 0;
      const height = map['@height'] || 0;
      const tilesetId = map['@tileset_id'] || 0;
      
      // @data는 RPG::Table (userdef)
      let tileData = null;
      if (map['@data'] && map['@data'].__data) {
        tileData = parseTable(map['@data'].__data);
      }
      
      // 이벤트 수
      const events = map['@events'] || {};
      const eventCount = Object.keys(events).length;
      
      const result = {
        id: mapId,
        name: mapNames[String(mapId)] || `Map${String(mapId).padStart(3, '0')}`,
        width,
        height,
        tilesetId,
        eventCount,
        layers: null,
      };
      
      // 타일 데이터를 레이어별로 분리
      if (tileData) {
        result.layers = [];
        for (let z = 0; z < tileData.zsize; z++) {
          const layer = [];
          for (let y = 0; y < tileData.ysize; y++) {
            const row = [];
            for (let x = 0; x < tileData.xsize; x++) {
              const idx = x + y * tileData.xsize + z * tileData.xsize * tileData.ysize;
              row.push(tileData.tiles[idx]);
            }
            layer.push(row);
          }
          result.layers.push(layer);
        }
      }
      
      results.push(result);
      console.log(`✓ ${file}: ${width}×${height}, tileset=${tilesetId}, events=${eventCount}`);
      
    } catch (e) {
      console.error(`✗ ${file}: ${e.message}`);
    }
  }
  
  return results;
}

// ── 실행 ──
const dataDir = path.resolve(__dirname, '../reference_old/Data');
console.log(`Parsing maps from: ${dataDir}\n`);

const maps = parseAllMaps(dataDir);

// 요약 통계
console.log(`\n=== 요약 ===`);
console.log(`총 맵 수: ${maps.length}`);

const sizes = maps.map(m => ({ w: m.width, h: m.height, area: m.width * m.height }));
const avgW = (sizes.reduce((s, m) => s + m.w, 0) / sizes.length).toFixed(1);
const avgH = (sizes.reduce((s, m) => s + m.h, 0) / sizes.length).toFixed(1);
const minArea = Math.min(...sizes.map(s => s.area));
const maxArea = Math.max(...sizes.map(s => s.area));

console.log(`평균 크기: ${avgW} × ${avgH}`);
console.log(`면적 범위: ${minArea} ~ ${maxArea} 타일`);

// 크기별 분포
const sizeGroups = { small: 0, medium: 0, large: 0, huge: 0 };
for (const s of sizes) {
  if (s.area <= 400) sizeGroups.small++;
  else if (s.area <= 1600) sizeGroups.medium++;
  else if (s.area <= 4000) sizeGroups.large++;
  else sizeGroups.huge++;
}
console.log(`크기 분포: 소(~400)=${sizeGroups.small}, 중(~1600)=${sizeGroups.medium}, 대(~4000)=${sizeGroups.large}, 초대(4000+)=${sizeGroups.huge}`);

// JSON 저장 (타일 데이터 포함)
const outputPath = path.resolve(__dirname, '../src/data/parsedMaps.json');
fs.writeFileSync(outputPath, JSON.stringify(maps, null, 2));
console.log(`\n저장됨: ${outputPath}`);

// 요약만 별도 저장 (타일 데이터 제외, 가볍게)
const summary = maps.map(m => ({
  id: m.id,
  name: m.name,
  width: m.width,
  height: m.height,
  tilesetId: m.tilesetId,
  eventCount: m.eventCount,
}));
const summaryPath = path.resolve(__dirname, '../src/data/mapSummary.json');
fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2));
console.log(`요약 저장됨: ${summaryPath}`);
