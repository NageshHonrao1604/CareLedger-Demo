"use strict";
const { Wallet, TypedDataEncoder, verifyTypedData, keccak256, toUtf8Bytes,
  randomBytes, hexlify, ZeroHash, verifyMessage } = ethers;
const hashJSON = value => keccak256(toUtf8Bytes(JSON.stringify(value)));
function check(ok, message) { if (!ok) throw new Error(message); }
function checkAmount(amount) {
  check(Number.isSafeInteger(amount) && amount > 0 && amount <= 100000,
    "Use a whole amount from 1 to 100,000 credits.");
}
const day = 86400;
const rules = {
  Register: ["regulator", "address provider"],
  Consent:  ["patient", "address patient", "address provider", "uint64 expiry"],
  Record:   ["provider", "address patient", "address provider", "bytes32 recordHash", "string uri"],
  Claim:    ["provider", "bytes32 recordHash", "uint256 amount"],
  Approve:  ["insurer", "bytes32 recordHash", "uint256 amount"],
  Withdraw: ["provider", "uint256 amount"],
  Revoke:   ["patient", "address patient", "address provider"]
};
function typesFor(kind) {
  const fields = [...rules[kind].slice(1), "uint256 nonce"];
  return { [kind]: fields.map(field => {
    const [type, name] = field.split(" ");
    return { name, type };
  }) };
}

async function sealRecord(index) {
  const notes = ["Visit A17 · Routine consultation · Follow-up scheduled",
    "Lab B29 · Sample processed · Report ready for collection"];
  const plain = {salt:hexlify(randomBytes(32)), note:notes[index]};
  const recordHash = hashJSON(plain);
  const key = await crypto.subtle.generateKey({name:"AES-GCM",length:256}, true, ["encrypt","decrypt"]);
  const iv = randomBytes(12);
  const ciphertext = await crypto.subtle.encrypt({name:"AES-GCM",iv},key,toUtf8Bytes(JSON.stringify(plain)));
  const recipient = await crypto.subtle.generateKey(
    {name:"RSA-OAEP", modulusLength:2048, publicExponent:new Uint8Array([1,0,1]), hash:"SHA-256"},
    false, ["wrapKey","unwrapKey"]);
  const wrapped = await crypto.subtle.wrapKey("raw",key,recipient.publicKey,{name:"RSA-OAEP"});
  return {recordHash, uri:"vault://" + hexlify(randomBytes(12)), iv, ciphertext, wrapped, recipient};
}

class Registry {
  #keys = {};
  #vault;
  constructor(provider = 0) {
    this.provider = provider;
    this.names = {regulator:"Regulator", patient:"Maya Rao",
      provider:["Harbor Hospital","Summit Diagnostics"][provider], insurer:"Atlas Insurance"};
    this.address = {};
    this.nonce = {};
    for (const role of Object.keys(this.names)) {
      this.#keys[role] = new Wallet(hexlify(randomBytes(32)));
      this.address[role] = this.#keys[role].address;
      this.nonce[role] = 0;
    }
    this.domain = {name:"MedicalRecordRegistry", version:"1", chainId:31337,
      verifyingContract:hexlify(randomBytes(20))};
    this.validators = ["Harbor Hospital","Lake Hospital","Atlas Insurance","Regulator"].map((name,i)=>{
      const key = new Wallet(hexlify(randomBytes(32)));
      this.#keys["node"+i] = key;
      return {name, address:key.address, online:true};
    });
    this.blocks = [];
    this.time = Math.floor(Date.now()/1000);
    this.pending = null;
    this.registered = false;
    this.expiry = 0;
    this.record = null;
    this.claim = 0;
    this.owed = 0;
    this.paid = 0;
  }

  get consent() { return this.expiry > this.time; }
  get next() {
    if (this.paid) return "Done";
    if (this.owed) return "Withdraw";
    if (!this.registered) return "Register";
    if (!this.consent) return "Consent";
    if (!this.record) return "Record";
    return this.claim ? "Approve" : "Claim";
  }

  async sign(kind, value, role = rules[kind][0]) {
    const message = {...value, nonce:this.nonce[role]};
    const signature = await this.#keys[role].signTypedData(this.domain, typesFor(kind), message);
    return {kind, message, signature};
  }

  authenticate(tx) {
    const {kind, message, signature} = tx;
    const role = rules[kind][0];
    const types = typesFor(kind);
    const recovered = verifyTypedData(this.domain, types, message, signature);
    check(recovered === this.address[role], "The recovered signer does not match the required role.");
    return {role, recovered, digest:TypedDataEncoder.hash(this.domain, types, message)};
  }

  validate(tx) {
    const proof = this.authenticate(tx);
    const {kind, message:m} = tx;
    check(m.nonce === this.nonce[proof.role], "This signer’s nonce has already been used or is out of sequence.");
    if ("patient" in m) check(m.patient === this.address.patient, "Unknown patient.");
    if ("provider" in m) check(m.provider === this.address.provider, "Unknown provider.");
    if (kind !== "Register") check(this.registered, "The provider is not registered.");
    if (["Record","Claim","Approve","Revoke"].includes(kind))
      check(this.consent, "Consent has expired or the patient has withdrawn it.");
    switch (kind) {
      case "Register":
        check(!this.registered, "This provider is already registered.");
        break;
      case "Consent":
        check(m.expiry > this.time, "The consent period has already ended.");
        break;
      case "Record":
        check(!this.record, "This case already contains a record.");
        check(this.#vault?.recordHash === m.recordHash && this.#vault.uri === m.uri,
          "The signed reference does not match the sealed file.");
        break;
      case "Claim":
      case "Approve":
        check(this.record && this.record.recordHash === m.recordHash, "The claim needs an existing record.");
        checkAmount(m.amount);
        if (kind === "Claim") check(!this.claim, "This record already has a claim.");
        else check(this.claim === m.amount && !this.owed && !this.paid, "No matching unpaid claim.");
        break;
      case "Withdraw":
        check(this.owed > 0 && m.amount === this.owed, "The provider has no matching unpaid balance.");
        break;
    }
    return proof;
  }

  async prepare(kind = this.next, amount = 2500) {
    check(!this.pending, "Finalize the pending transaction first.");
    const renewing = kind === "Consent" && this.registered && !this.consent;
    check(kind === this.next || kind === "Revoke" || renewing, "Complete the previous step first.");
    const parties = {patient:this.address.patient, provider:this.address.provider};
    let value;
    switch (kind) {
      case "Register": value = {provider:parties.provider}; break;
      case "Consent": value = {...parties, expiry:this.time + day}; break;
      case "Revoke": value = parties; break;
      case "Record":
        this.#vault = await sealRecord(this.provider);
        value = {...parties, recordHash:this.#vault.recordHash, uri:this.#vault.uri};
        break;
      case "Claim":
        checkAmount(amount);
        value = {recordHash:this.record.recordHash, amount};
        break;
      case "Approve": value = {recordHash:this.record.recordHash, amount:this.claim}; break;
      case "Withdraw": value = {amount:this.owed}; break;
      default: throw new Error("This case is complete.");
    }
    const tx = await this.sign(kind,value);
    this.pending = {tx, ...this.validate(tx)};
  }

  // One shared state, one proposal and a 3-of-4 signed decision. No QBFT rounds.
  async commit() {
    check(this.pending, "Sign a transaction first.");
    const {tx} = this.pending;
    const {role} = this.validate(tx);
    const block = {height:this.blocks.length+1, previous:this.blocks.at(-1)?.hash || ZeroHash,
      timestamp:this.time, tx};
    const hash = hashJSON(block);
    const votes = [];
    for (const [i, node] of this.validators.entries()) {
      if (!node.online) continue;
      this.validate(tx);
      votes.push({i, signature:await this.#keys["node"+i].signMessage(hash)});
    }
    check(this.validVotes(hash,votes), "At least three validators must sign. Bring another validator online.");
    const m = tx.message;
    switch (tx.kind) {
      case "Register": this.registered = true; break;
      case "Consent": this.expiry = m.expiry; break;
      case "Revoke": this.expiry = 0; break;
      case "Record": this.record = {recordHash:m.recordHash, uri:m.uri}; break;
      case "Claim": this.claim = m.amount; break;
      case "Approve": this.owed = m.amount; break;
      case "Withdraw": this.owed = 0; this.paid += m.amount; break;
    }
    this.blocks.push({...block, hash, votes});
    this.nonce[role]++;
    this.pending = null;
    this.time++;
  }

  validVotes(hash, votes) {
    const unique = new Set(votes.map(v=>v.i));
    return unique.size >= 3 && unique.size === votes.length &&
      votes.every(v=>this.validators[v.i]?.address === verifyMessage(hash,v.signature));
  }

  verifyHistory(blocks = this.blocks) {
    let previous = ZeroHash;
    const nonces = {};
    for (const role of Object.keys(this.nonce)) nonces[role] = 0;
    for (const [i,{hash,votes,...block}] of blocks.entries()) {
      const {role} = this.authenticate(block.tx);
      check(block.tx.message.nonce === nonces[role]++, "Invalid transaction sequence.");
      check(block.previous === previous && block.height === i+1 && hash === hashJSON(block),
        "The stored block hash or previous link does not match.");
      check(this.validVotes(hash,votes), "The block lacks three valid validator signatures.");
      previous = hash;
    }
    check(previous === (this.blocks.at(-1)?.hash || ZeroHash), "The chain tip differs.");
  }

  get encryptedFile() {
    if (!this.record) return null;
    return {ciphertext:hexlify(new Uint8Array(this.#vault.ciphertext)), iv:hexlify(this.#vault.iv),
      wrappedKey:hexlify(new Uint8Array(this.#vault.wrapped))};
  }

  async readRecord() {
    check(this.record && this.consent, "Access denied. The provider needs active consent.");
    const file = this.#vault;
    const key = await crypto.subtle.unwrapKey("raw",file.wrapped,file.recipient.privateKey,
      {name:"RSA-OAEP"}, {name:"AES-GCM"},false,["decrypt"]);
    const bytes = await crypto.subtle.decrypt({name:"AES-GCM",iv:file.iv},key,file.ciphertext);
    const content = JSON.parse(new TextDecoder().decode(bytes));
    check(hashJSON(content) === this.record.recordHash, "Record hash mismatch.");
    return content.note;
  }
}
