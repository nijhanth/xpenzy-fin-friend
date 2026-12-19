import { generateKeyPairSync } from 'node:crypto';
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pub = publicKey.export({ type: 'spki', format: 'der' }).subarray(-65);
const privJwk = privateKey.export({ format: 'jwk' });
const b64 = (buf) => Buffer.from(buf).toString('base64url');
console.log('VITE_VAPID_PUBLIC_KEY=' + b64(pub));
console.log('VAPID_PUBLIC_KEY=' + b64(pub));
console.log('VAPID_PRIVATE_KEY=' + privJwk.d);
console.log('PUSH_CRON_SECRET=' + b64(Buffer.from(crypto.getRandomValues(new Uint8Array(32)))));
