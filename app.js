"use strict";
const $ = id => document.getElementById(id);
const screenRoot = $("screen");
const sequence = ["Register","Consent","Record","Claim","Approve","Withdraw"];
const titles = {
  Register:"Register provider", Consent:"Grant consent", Record:"Add record", Claim:"Submit claim",
  Approve:"Approve claim", Withdraw:"Withdraw funds", Revoke:"Revoke consent", Done:"Claim settled"
};
const actions = {
  Register:"Provider registered", Consent:"Consent granted", Record:"Record added", Claim:"Claim submitted",
  Approve:"Claim approved", Withdraw:"Payment withdrawn", Revoke:"Consent revoked"
};
const signs = {regulator:"Regulator",patient:"Patient",provider:"Provider",insurer:"Insurer"};
const paths = {
  check:"M5 12l5 5L20 6", play:"M7 4l13 8-13 8Z", pause:"M8 5v14M16 5v14",
  reset:"M4 5v6h6 M4 11a8 8 0 1 1 2 7", pen:"M15 5l4 4M4 20l4-1L21 6l-3-3L5 16Z",
  shield:"M12 2l9 4v6q-1 7-9 10Q4 19 3 12V6ZM8 12l3 3 5-6",
  lock:"M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3M12 14v3",
  doc:"M5 2h10l4 4v16H5ZM9 11h6M9 15h6M9 7h2",
  clock:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
  pay:"M3 5h18v14H3ZM3 10h18M7 15h3"
};
const icon = name => `<svg width="17" height="17" viewBox="0 0 24 24" fill="${name==="play"?"currentColor":"none"}" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
const escapeHTML = text => String(text).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const short = value => value.slice(0,8)+"…"+value.slice(-6);
const units = amount => amount.toLocaleString("en-US")+" credits";
const date = seconds => new Date(seconds*1000).toLocaleString("en-GB",{dateStyle:"medium",timeStyle:"medium"});
const fact = (name,value) => `<div><dt>${name}</dt><dd>${value}</dd></div>`;
const button = (action,text,style="") => `<button class="${style}" data-action="${action}">${text}</button>`;
const details = (title,data) => `<details><summary>${title}</summary><pre>${escapeHTML(JSON.stringify(data,null,2))}</pre></details>`;
const heading = (title,text,control="") => `<div class="line title"><div><h1>${title}</h1><p>${text}</p></div>${control}</div>`;
let ledger, page="simulation", amount=2500, playing=false, busy=false, timer, notice="";
const online = () => ledger.validators.filter(node=>node.online).length;

function artwork(kind) {
  const symbol = ({Consent:"pen",Record:"lock",Claim:"doc",Approve:"shield",Withdraw:"pay",Revoke:"lock",Done:"check"})[kind];
  const subject = kind==="Register" ?
    '<path fill="#b5e3d6" d="M20 94V44h95v50Z"/><path d="M40 94V20h55v74Z" fill="white"/><path d="M56 94V73h22v21M67 73v21M49 56h8m6 0h8m6 0h8M27 55h6m-6 11h6m-6 11h6m68-22h7m-7 11h7m-7 11h7"/><path fill="#08735f" d="M64 28h6v6h6v6h-6v6h-6v-6h-6v-6h6Z"/>' :
    '<rect x="33" y="22" width="69" height="77" rx="7" fill="#a9dcca" transform="rotate(-9 67 60)"/><rect x="42" y="13" width="69" height="82" rx="7" fill="white"/><path transform="translate(56 22) scale(1.55)" d="'+paths[symbol]+'"/><path d="M55 69h42m-42 10h28"/>';
  return `<svg class="art" aria-hidden="true" viewBox="0 0 150 115">
    <circle cx="73" cy="58" r="51" fill="#ccece0"/>
    <g stroke="#1b7564" stroke-linejoin="round" fill="none" stroke-linecap="round" stroke-width="2.3">
    <path d="M13 94h114M16 20v10m-5-5h10m102 8v8m-4-4h8"/>${subject}
    <circle cx="110" cy="84" r="19" fill="#08735f" stroke="#e7f5f0" stroke-width="4"/>
    <path d="m102 84 5 5 10-11" stroke="white" stroke-width="3"/></g></svg>`;
}

function progress(kind) {
  const l=ledger;
  const complete=sequence.map(step=>l.blocks.some(b=>b.tx.kind===step));
  const steps=sequence.map((item,i)=>{
    const active=item===kind;
    const status=active?"active":complete[i]?"done":"";
    return `<li class="${status}" aria-label="${titles[item]}" ${active?'aria-current="step"':""}>
      <b>${status==="done"?icon("check"):i+1}</b><span class="stepname">${titles[item]}</span></li>`;
  }).join("");
  return `<aside class="card steps"><div class="line"><h2>Case progress</h2><span class="label">${complete.filter(Boolean).length} of 6</span></div>
    <ol>${steps}</ol><div class="caseinfo">
    <div class="line"><small>Patient</small>${l.names.patient}</div>
    <div class="line"><small>Consent</small>${l.consent?"Active":l.expiry?"Expired":l.blocks.some(b=>b.tx.kind==="Revoke")?"Revoked":"Not granted"}</div>
    <div class="line"><small>Available</small>${units(l.owed)}</div>
    <div class="line"><small>Paid</small>${units(l.paid)}</div>
    </div></aside>`;
}

function casePanel(kind) {
  const l=ledger, provider=l.names.provider;
  const info={
    Register:["Register a healthcare provider","The regulator signs the provider’s address to allow it to add records and submit claims."],
    Consent:["Grant access for 24 hours","Maya signs a consent message for "+provider+". Only this provider receives permission for the case."],
    Record:["Protect the medical record","The provider encrypts the fictional record. Only its salted hash and a storage reference go on the ledger with the signed transaction."],
    Claim:["Submit an insurance claim","The provider signs the claim amount and links it to the verified record. The insurer can check the reference without reading the file."],
    Approve:["Approve the claim","Atlas Insurance checks the record reference, consent and amount. Approval makes the funds available for withdrawal."],
    Withdraw:["Collect the payment","The provider signs a withdrawal. The registry clears the amount owed before crediting the provider."],
    Revoke:["Revoke provider access","Maya’s signature will stop future access through the registry. Earlier blocks remain in the audit trail."],
    Done:["Claim settled",provider+" received "+units(l.paid)+". You can now check the signatures, inspect the encrypted record or test a modified copy."]
  };
  const [title,desc]=info[kind];
  const pending=l.pending;
  const role=kind==="Done"?null:rules[kind][0];
  let left=role?fact("Signer · "+signs[role],l.names[role]+'<small>'+short(l.address[role])+'</small>'):fact("Paid to provider",units(l.paid));
  let right=fact("Provider",provider);
  if (kind==="Register"&&!pending) right=fact("Provider",`<select id="provider" aria-label="Choose provider"><option value="0">Harbor Hospital</option><option value="1" ${l.provider?"selected":""}>Summit Diagnostics</option></select>`);
  if (kind==="Claim"&&!pending) right=fact("Claim amount in credits",`<input type="number" aria-label="Claim amount" id="amount" min="1" max="100000" step="1" value="${amount}">`);
  if (kind==="Claim"&&pending) right=fact("Signed claim",units(pending.tx.message.amount));
  if (kind==="Approve"||kind==="Withdraw") right=fact("Claim amount",units(l.claim));
  if (kind==="Record") right=fact("Off-chain file",l.provider?"Lab report B29":"Visit summary A17");
  if (kind==="Done") right=fact("Signed blocks",l.blocks.length);
  if (kind==="Consent") right=fact("Access ends",date(l.time+day));
  let action=button("sign",icon("pen")+"Sign & verify","primary");
  let hint="<p>Sign with the "+signs[role]?.toLowerCase()+"’s demo key. The network checks the signature before voting.</p>";
  if(pending){
    hint=`<div><div class="stamp">${icon("shield")} Signature verified</div>
      ${button("signature","Inspect signature · Nonce "+pending.tx.message.nonce,"link")}</div>`;
    action=button("commit",icon("check")+"Finalize block","primary");
  }else if(kind==="Done"){
    hint='<span class="stamp">'+icon("check")+'Payment complete</span>';
    action=button("audit","View audit trail","primary");
  }
  const renewal=kind==="Consent"&&l.blocks.some(b=>b.tx.kind==="Consent");
  const intro=kind==="Done"?"Complete":renewal?"Renew consent":kind==="Revoke"?"Patient control":"Step "+(sequence.indexOf(kind)+1)+" of 6";
  return `<section class="card">
    <div class="intro"><div><div class="kicker">${intro}</div><h2>${title}</h2><p>${desc}</p></div>${artwork(kind)}</div>
    <dl class="facts">${left+right}</dl>
    <div class="line actions">${hint}${action}</div>
  </section>`;
}

function simulation(){
  const l=ledger;
  const kind=l.pending?.tx.kind||l.next;
  const count=online();
  const status=count<3?"Voting paused. Reconnect at least "+(3-count)+" more to finalize a block.":"Three signatures finalize a block. Select a validator to take it offline.";
  const nodes=l.validators.map((v,i)=>`<button class="node" data-node="${i}" aria-pressed="${v.online}" title="${v.online?"Online":"Offline"} · Toggle availability">${v.name}</button>`).join("");
  const auto=kind==="Done"?button("reset","New case","primary"):button("play",playing?icon("pause")+"Pause demo":icon("play")+"Run demo");
  let manage=l.consent&&!l.pending?`<section class="card pad"><div class="line"><h2>Consent</h2><span class="tag">Active</span></div>
    <p>Access ends ${date(l.expiry)} on the simulated clock.</p>
    <div class="buttons">${button("revoke","Revoke consent","link")}${button("expire","Advance 24 hours","link")}</div></section>`:"";
  if(!l.pending&&!l.consent&&(l.owed||l.paid)){
    manage=`<section class="card pad"><h2>Consent ${l.expiry?"expired":"revoked"}</h2>
      <p>The provider cannot open the record. The approved payment is unaffected.</p>
      ${button("renew","Renew consent","link")}</section>`;
  }
  return heading("Record to reimbursement","Follow a healthcare transaction from digital signature to claim settlement.",auto)+
    `<div class="grid">${progress(kind)}<div class="stack">
    ${notice?'<div class="note" role="status">'+escapeHTML(notice)+'</div>':""}
    ${casePanel(kind)}
    <section class="card pad network"><div class="line"><h2>Permissioned network</h2>
    <span class="tag ${count<3?'low':''}">${count} of 4 online</span></div><p>${status}</p><div class="nodes">${nodes}</div></section>
    ${manage}</div></div>`;
}

function audit(){
  const l=ledger;
  let html=heading("Audit trail","Inspect the shared history and compare it with the provider’s private storage.",
    l.blocks.length?button("verify",icon("shield")+"Verify chain","primary"):"");
  const rows=l.blocks.slice().reverse().map(b=>{
    const signer=l.names[rules[b.tx.kind][0]];
    return `<article class="row pad"><span class="chip">${b.height}</span><div>
      <h3>${actions[b.tx.kind]}</h3>
      <p>${signer} · ${b.votes.length} validator signatures · ${date(b.timestamp)}</p>
      <small>Block hash <code>${short(b.hash)}</code></small></div>
      ${button("view-"+b.height,"Inspect")}</article>`;
  }).join("");
  html+='<div class="stack"><section class="card">'+
    (rows||'<div class="empty"><h2>No finalized blocks yet</h2><p>Register a provider to create the first block.</p>'+button("simulation","Open simulation")+'</div>')+'</section>';
  if(l.record)html+=`<section class="card pad vault"><h2>Off-chain vault</h2>
    <p>The provider holds the encrypted file. The ledger stores its hash and an opaque reference. Consent is ${l.consent?"active":"inactive"}.</p>
    <div class="buttons">${button("read",icon("lock")+"Decrypt as provider")}${button("encrypted","Inspect ciphertext","link")}</div>
    <div id="readout" role="status"></div></section>`;
  return html+"</div>";
}

const cases = [
  ["Altered consent","Change the signed consent expiry by one second.","recovered signer"],
  ["Replayed consent","Send the same signed consent again.","nonce"],
  ["Wrong role","Let the patient sign a registration reserved for the regulator.","recovered signer"],
  ["Expired access","Try to access the encrypted file after 24 hours.","Access denied"],
  ["Altered block","Change a finalized block’s timestamp in a copy.","block hash"],
  ["Second withdrawal","Request the same payment again after the provider has collected it.","unpaid balance"]
];
function security(){
  return heading("Security tests","Each test uses a separate fictional case. Your current ledger stays unchanged.")+
    '<section class="card">'+cases.map(([title,desc],i)=>
      `<article class="pad"><div class="row"><span class="chip">${icon(["pen","reset","shield","clock","doc","pay"][i])}</span>
      <div><h3>${title}</h3><p>${desc}</p></div>${button("test-"+i,"Run test")}</div>
      <div id="result-${i}" role="status"></div></article>`).join("")+'</section>';
}
async function exercise(i){
  const demo=new Registry();
  for(let j=0;j<[2,2,0,3,1,6][i];j++) {
    await demo.prepare();
    await demo.commit();
  }
  const copy=structuredClone(demo.blocks);
  try {
    switch(i){
      case 0: copy[1].tx.message.expiry++; demo.authenticate(copy[1].tx); break;
      case 1: demo.validate(copy[1].tx); break;
      case 2: demo.validate(await demo.sign("Register",{provider:demo.address.provider},"patient")); break;
      case 3: demo.time+=day; await demo.readRecord(); break;
      case 4: copy[0].timestamp++; demo.verifyHistory(copy); break;
      case 5: demo.validate(await demo.sign("Withdraw",{amount:demo.paid})); break;
    }
  } catch(error) {
    if(!error.message.includes(cases[i][2]))throw error;
    return error.message;
  }
  throw new Error("The expected rejection did not occur.");
}
function modal(title,html){
  $("dialog-title").textContent=title;
  $("detail").innerHTML=html;
  $("dialog").showModal();
}
function inspect(block){
  const tx=block?block.tx:ledger.pending.tx;
  const proof=ledger.authenticate(tx);
  const references=block?fact("Block hash",block.hash)+fact("Previous hash",block.previous)+
    fact("Signed by",block.votes.map(v=>ledger.validators[v.i].name).join(", ")):"";
  modal(block?"Block "+block.height+" · "+actions[tx.kind]:"Signed transaction",
    '<div class="stamp">'+icon("shield")+'ECDSA signature verified</div><p>The recovered address matches the registered key for '+ledger.names[proof.role]+'.</p><dl>'+
    fact("Recovered signer",proof.recovered)+fact("EIP-712 digest",proof.digest)+fact("Signature",tx.signature)+references+
    '</dl>'+details("Signed fields and domain",{domain:ledger.domain,type:tx.kind,message:tx.message})+
    (block?details("Validator signatures",block.votes):""));
}

function render(){
  document.querySelectorAll("nav button").forEach(el=>{
    if(el.dataset.page===page)el.setAttribute("aria-current","page");
    else el.removeAttribute("aria-current");
  });
  screenRoot.innerHTML=page==="audit"?audit():page==="tests"?security():simulation();
}
function pause(){
  clearTimeout(timer);
  playing=false;
}
function navigate(target){
  pause();
  page=target;
  render();
  window.scrollTo(0,0);
}
function alertUser(error){
  $("error").textContent=error.message;
  $("error").hidden=false;
  $("error").scrollIntoView({block:"nearest"});
}
async function advance(kind){
  if(ledger.pending){
    await ledger.commit();
    const b=ledger.blocks.at(-1);
    notice="Block "+b.height+" finalized · "+actions[b.tx.kind]+" · "+b.votes.length+" validator signatures";
  }else{
    notice="";
    await ledger.prepare(kind,amount);
  }
  if(ledger.next==="Done"&&!ledger.pending)pause();
}
async function perform(action){
  if(busy)return;
  busy=true;
  $("error").hidden=true;
  const auto=action==="tick";
  if(!auto&&action!=="play")pause();
  const oldPage=page;
  try {
    if(action==="play"&&playing){pause();render();return;}
    if(auto||["play","sign","commit","revoke","renew"].includes(action)){
      if(action==="play")playing=true;
      await advance({revoke:"Revoke",renew:"Consent"}[action]);
      render();
      if(playing)timer=setTimeout(()=>perform("tick"),ledger.pending?1800:1500);
    }else if(action==="simulation"||action==="audit"||action==="tests")navigate(action);
    else if(action==="reset"){
      if(page==="simulation")render();
      modal("Reset this session?",'<p>This removes the fictional keys, records, votes and payments in this tab.</p><div class="buttons">'+button("confirm","Reset case","primary")+button("cancel","Cancel")+'</div>');
    }else if(action==="confirm"){
      $("dialog").close();
      ledger=new Registry();
      amount=2500;notice="";
      navigate("simulation");
    }else if(action==="cancel")$("dialog").close();
    else if(action==="guide"){
      if(page==="simulation")render();
      modal("How CareLedger works",`<p>Choose Run demo for automatic playback. For manual control, sign each step and then finalize its block.</p>
        <div><h3>Who signed?</h3><p>Each role has a temporary secp256k1 key. The registry verifies EIP-712 signatures, roles and one-use transaction numbers called nonces.</p></div>
        <div><h3>What stays private?</h3><p>AES-256-GCM encrypts a fictional record. RSA-OAEP wraps its key for the provider. Only a salted Keccak-256 hash and reference identify the file on the ledger.</p></div>
        <div><h3>What makes a block final?</h3><p>Three of four validators must sign. Switch two off to stop finalization, then reconnect one and try again.</p></div>
        <p>This browser models a registry and a QBFT voting threshold. It runs no Besu nodes, Solidity contracts or real payments. Use fictional data only.</p>`);
    }else if(action==="signature"){render();inspect(null);}
    else if(action==="expire"){
      ledger.time+=day;
      notice="The simulated clock advanced 24 hours. Access has expired.";
      render();
    }else if(action==="verify"){
      ledger.verifyHistory();
      modal("Chain verified",'<p>All '+ledger.blocks.length+' blocks passed the signer, nonce, hash link and validator signature checks.</p>');
    }else if(action==="encrypted")modal("Encrypted file",details("AES-GCM ciphertext and wrapped key",ledger.encryptedFile));
    else if(action==="read"){
      const note=await ledger.readRecord();
      $("readout").innerHTML='<div class="note"><b>Hash verified</b><br>'+escapeHTML(note)+'</div>';
    }else if(action.startsWith("view-"))inspect(ledger.blocks[Number(action.slice(5))-1]);
    else if(action.startsWith("test-")){
      const i=Number(action.slice(5));
      const result=$("result-"+i);
      result.textContent="Checking…";
      const reason=await exercise(i);
      result.innerHTML='<div class="note"><b>Blocked.</b> '+escapeHTML(reason)+'</div>';
    }else if(action.startsWith("node-")){
      const i=Number(action.slice(5));
      const node=ledger.validators[i];
      node.online=!node.online;
      render();
      document.querySelector('[data-node="'+i+'"]').focus({preventScroll:true});
    }
  }catch(error){
    pause();
    if(oldPage==="simulation")render();
    if(action.startsWith("test-"))$("result-"+action.slice(5)).textContent="Test failed.";
    alertUser(error);
  }finally{
    busy=false;
  }
}

document.addEventListener("click",event=>{
  const el=event.target.closest("button");
  if(!el||el.disabled||busy)return;
  const d=el.dataset;
  if(d.node!==undefined)perform("node-"+d.node);
  else if(d.page||d.action)perform(d.page||d.action);
});
document.addEventListener("change",event=>{
  if(event.target.id==="provider"&&!busy&&!ledger.pending&&!ledger.registered){
    const previous=ledger;
    ledger=new Registry(Number(event.target.value));
    ledger.validators.forEach((v,i)=>v.online=previous.validators[i].online);
    render();
  }
});
document.addEventListener("input",event=>{
  if(event.target.id==="amount")amount=Number(event.target.value);
});
$("close").onclick=()=>$("dialog").close();
$("reset").innerHTML=icon("reset")+"Reset";
try{
  check(window.crypto?.subtle && window.ethers,"Open index.html in a current Chrome or Edge browser with the vendor folder beside it.");
  ledger=new Registry();
  render();
}catch(error){alertUser(error);}
