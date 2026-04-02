/**
 * Port of protobuf.rs native buffer manipulations to Node.js
 */

export function encodeVarint(value) {
  const buf = [];
  let num = BigInt(value);
  while (num >= 0x80n) {
    buf.push(Number((num & 0x7Fn) | 0x80n));
    num >>= 7n;
  }
  buf.push(Number(num));
  return Buffer.from(buf);
}

export function readVarint(data, offset = 0) {
  let result = 0n;
  let shift = 0n;
  let pos = offset;

  while (pos < data.length) {
    const byte = data[pos];
    result |= BigInt(byte & 0x7F) << shift;
    pos++;
    if ((byte & 0x80) === 0) {
      break;
    }
    shift += 7n;
  }

  return { value: Number(result), newOffset: pos };
}

export function skipField(data, offset, wireType) {
  switch (wireType) {
    case 0: { // Varint
      const { newOffset } = readVarint(data, offset);
      return newOffset;
    }
    case 1: { // 64-bit
      return offset + 8;
    }
    case 2: { // Length-delimited
      const { value: length, newOffset } = readVarint(data, offset);
      return newOffset + length;
    }
    case 5: { // 32-bit
      return offset + 4;
    }
    default:
      throw new Error(`unknown_wire_type: ${wireType}`);
  }
}

export function removeField(data, fieldNum) {
  const chunks = [];
  let offset = 0;

  while (offset < data.length) {
    const startOffset = offset;
    let tag, newOffset;
    try {
      ({ value: tag, newOffset } = readVarint(data, offset));
    } catch {
      break; // incomplete
    }

    const wireType = tag & 7;
    const currentField = tag >> 3;

    if (currentField === fieldNum) {
      offset = skipField(data, newOffset, wireType);
    } else {
      const nextOffset = skipField(data, newOffset, wireType);
      chunks.push(data.subarray(startOffset, nextOffset));
      offset = nextOffset;
    }
  }

  return Buffer.concat(chunks);
}

export function encodeLenDelimField(fieldNum, data) {
  const tag = (fieldNum << 3) | 2;
  return Buffer.concat([
    encodeVarint(tag),
    encodeVarint(data.length),
    data
  ]);
}

export function encodeStringField(fieldNum, value) {
  return encodeLenDelimField(fieldNum, Buffer.from(value, 'utf8'));
}

export function encodeVarintField(fieldNum, value) {
  const tag = (fieldNum << 3) | 0;
  return Buffer.concat([
    encodeVarint(tag),
    encodeVarint(value)
  ]);
}

export function createOauthInfo(accessToken, refreshToken, expiry, isGcpTos) {
  const field1 = encodeStringField(1, accessToken);
  const field2 = encodeStringField(2, "Bearer");
  const field3 = encodeStringField(3, refreshToken);
  
  const timestampTag = (1 << 3) | 0;
  const timestampMsg = Buffer.concat([
    encodeVarint(timestampTag),
    encodeVarint(expiry)
  ]);
  const field4 = encodeLenDelimField(4, timestampMsg);
  
  const field6 = isGcpTos ? encodeVarintField(6, 1) : Buffer.alloc(0);

  return Buffer.concat([field1, field2, field3, field4, field6]);
}

export function createUnifiedStateEntry(sentinelKey, payload) {
  // payload is raw buffer
  const b64 = payload.toString('base64');
  const row = encodeStringField(1, b64);
  const dataEntry = Buffer.concat([
    encodeStringField(1, sentinelKey),
    encodeLenDelimField(2, row)
  ]);
  const topic = encodeLenDelimField(1, dataEntry);
  return topic.toString('base64');
}

export function createStringValuePayload(value) {
  return encodeStringField(3, value);
}

export function createMinimalUserStatusPayload(email) {
  return Buffer.concat([
    encodeStringField(3, email),
    encodeStringField(7, email)
  ]);
}

export function createOldFormatOauthField(accessToken, refreshToken, expiry) {
  const tag1 = (1 << 3) | 2;
  const f1 = Buffer.concat([encodeVarint(tag1), encodeVarint(accessToken.length), Buffer.from(accessToken)]);

  const tag2 = (2 << 3) | 2;
  const tt = "Bearer";
  const f2 = Buffer.concat([encodeVarint(tag2), encodeVarint(tt.length), Buffer.from(tt)]);

  const tag3 = (3 << 3) | 2;
  const f3 = Buffer.concat([encodeVarint(tag3), encodeVarint(refreshToken.length), Buffer.from(refreshToken)]);

  const timestampTag = (1 << 3) | 0;
  const timestampMsg = Buffer.concat([encodeVarint(timestampTag), encodeVarint(expiry)]);
  const tag4 = (4 << 3) | 2;
  const f4 = Buffer.concat([encodeVarint(tag4), encodeVarint(timestampMsg.length), timestampMsg]);

  const oauthInfo = Buffer.concat([f1, f2, f3, f4]);
  
  const tag6 = (6 << 3) | 2;
  return Buffer.concat([encodeVarint(tag6), encodeVarint(oauthInfo.length), oauthInfo]);
}

export function createEmailField(email) {
  const tag = (2 << 3) | 2;
  return Buffer.concat([encodeVarint(tag), encodeVarint(email.length), Buffer.from(email)]);
}
