// Plays the state that issues ID cards: signs sample cards the way a real chip's data is signed.
// The private key stays on this machine; the server only needs authority.pub.
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const dir = new URL(".", import.meta.url);
const keyFile = new URL("authority.key", dir);
if (!existsSync(keyFile)) {
  const { privateKey } = generateKeyPairSync("ed25519");
  writeFileSync(keyFile, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
}
const privateKey = createPrivateKey(readFileSync(keyFile));
const publicKey = createPublicKey(privateKey).export({ type: "spki", format: "der" }).toString("base64");
writeFileSync(new URL("authority.pub", dir), publicKey + "\n");

// Card data, like the chip's first data group: who the holder is and until when the card is valid.
const holders = {
  "youssef-alaoui": { documentNumber: "BK482913", surname: "ALAOUI", givenNames: "YOUSSEF", dateOfBirth: "1999-03-14", expiryDate: "2031-06-30" },
  "salma-bennani": { documentNumber: "AB118402", surname: "BENNANI", givenNames: "SALMA", dateOfBirth: "2002-11-02", expiryDate: "2033-01-15" },
  "omar-tazi": { documentNumber: "CD730551", surname: "TAZI", givenNames: "OMAR", dateOfBirth: "1987-07-21", expiryDate: "2029-09-09" },
  "nora-idrissi-too-young": { documentNumber: "EE905173", surname: "IDRISSI", givenNames: "NORA", dateOfBirth: "2011-05-30", expiryDate: "2032-02-01" },
  "karim-fassi-expired": { documentNumber: "FG227804", surname: "FASSI", givenNames: "KARIM", dateOfBirth: "1990-01-09", expiryDate: "2024-12-31" },
};

const card = (holder) => {
  const dg1 = Buffer.from(JSON.stringify({ nationality: "MAR", ...holder }));
  return { format: "evote-mock-cnie/v1", dg1: dg1.toString("base64"), signature: sign(null, dg1, privateKey).toString("base64") };
};

for (const [name, holder] of Object.entries(holders)) {
  writeFileSync(new URL(`cards/${name}.json`, dir), JSON.stringify(card(holder), null, 2) + "\n");
}
// Salma's card with the birth year changed after signing: the signature no longer matches.
const forged = card(holders["salma-bennani"]);
forged.dg1 = Buffer.from(Buffer.from(forged.dg1, "base64").toString().replace("2002", "1992")).toString("base64");
writeFileSync(new URL("cards/salma-bennani-forged.json", dir), JSON.stringify(forged, null, 2) + "\n");

console.log(`Signed ${Object.keys(holders).length + 1} cards. Issuer public key:\n${publicKey}`);
