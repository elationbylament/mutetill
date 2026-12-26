import "./style.css";
import QRCode from "qrcode";
import {
  buildRequest, encodeFragment, decodeFragment, isExpired, maskMiddle,
  createReceipt, verifyReveal, parseReceiptJson, fingerprint,
  RECEIPT_FIELDS, type PaymentRequest, type Receipt, type ReceiptField, type TokenSymbol,
} from "./core";
import {
  loadSdk, createIdentity, restoreIdentity, forgetIdentity,
  isValidPayAddress, decodePayAddress, SDK_PACKAGE, SDK_VERSION,
} from "./sdk";

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

let myPayAddress: string | null = null;
let currentRequest: PaymentRequest | null = null;
let currentReceipt: Receipt | null = null;

const logoSvg = `<svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
  <rect x="1" y="1" width="26" height="26" rx="6" stroke="#1B1C1A" stroke-width="1.8"/>
  <path d="M8 19.5v-11l4 4.8 4-4.8v11" stroke="#1B1C1A" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M19.5 8.5h2.5" stroke="#004027" stroke-width="2" stroke-linecap="round"/></svg>`;

const icon = (paths: string) =>
  `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICONS = {
  identity: icon('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="11" r="2"/><path d="M5.5 16.5c.6-1.4 1.7-2 3-2s2.4.6 3 2"/><path d="M15 9.5h3.5M15 13h3.5"/>'),
  requests: icon('<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M9 12h6M9 16h6"/>'),
  validate: icon('<path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6z"/><path d="M9 12l2 2 4-4"/>'),
  privacy: icon('<path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6z"/>'),
  receipts: icon('<path d="M6 3h12v18l-2-1.4L14 21l-2-1.4L10 21l-2-1.4L6 21z"/><path d="M9.5 8h5M9.5 12h5"/>'),
  developers: icon('<path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/>'),
  status: icon('<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>'),
  eyeOff: icon('<path d="M3 12c2.4-3.6 5.5-5.4 9-5.4 1.5 0 2.9.3 4.2 1M21 12c-1 1.5-2.2 2.7-3.5 3.6M9.9 5.9C7.3 6.5 5 8.5 3 12c2.4 3.6 5.5 5.4 9 5.4 1.3 0 2.6-.3 3.8-.8"/><path d="M4 4l16 16"/>'),
};

document.querySelector("#app")!.innerHTML = `
<header class="topbar">
  <div class="topbar-inner">
    <a class="brand" href="#top">${logoSvg}<span>MuteTill</span></a>
    <nav class="topnav">
      <a href="#request">Product</a>
      <a href="#preflight">How it works</a>
      <a href="#agent">Developers</a>
      <a href="https://github.com/elationbylament/mutetill" target="_blank" rel="noreferrer">GitHub</a>
    </nav>
    <div class="topbar-right">
      <span class="sdk-line"><span class="dot" id="sdk-dot"></span><span id="sdk-status">Loading ${SDK_PACKAGE}@${SDK_VERSION}…</span></span>
      <a class="btn-primary" href="#request">Create request</a>
    </div>
  </div>
</header>

<main id="top">
  <section class="hero">
    <div class="hero-copy">
      <h1>Get paid without publishing the invoice.</h1>
      <p class="sub">MuteTill lets AI agents and creators issue payment requests that settle privately
      through the AnomaPay shielded pool on BNB Smart Chain.</p>
      <div class="cta-row">
        <a class="btn-primary btn-lg" href="#request">Create a payment request</a>
        <a class="btn-secondary btn-lg" href="#preflight">See how privacy works</a>
      </div>
      <p class="proof">Settled via the AnomaPay shielded pool · Non-custodial · No wallet connection ·
      No seed phrase · Runs the official AnomaPay SDK in your browser</p>
    </div>
    <div aria-label="Sample payment request">
      <div class="invoice">
        <div class="invoice-head">
          <span class="invoice-id">REQ-2026-0841</span>
          <span class="status-tag"><span class="dot"></span>Awaiting payment</span>
        </div>
        <div class="invoice-body">
          <div class="amount-row"><span>Amount due</span><span class="amount-due">25.00 <span>USDT</span></span></div>
          <div class="inv-row"><span>Recipient</span><span class="inv-val mono">3MSohRMrr5••••••••••gvbuNpvBWq</span></div>
          <div class="inv-row"><span>Note</span><span class="inv-val">Research report, December</span></div>
          <div class="inv-row"><span>Network</span><span class="inv-val">BNB Smart Chain</span></div>
        </div>
        <div class="public-strip">
          <span class="ps-label">${ICONS.eyeOff}Public view:</span>
          <span class="ps-val">Amount hidden, Recipient hidden</span>
        </div>
      </div>
      <p class="panel-foot">Sample request. Details travel in the link fragment, not on a server.</p>
    </div>
  </section>

  <section class="pay-wrap"><div class="pay-doc hidden" id="pay-view"></div></section>

  <section class="workspace">
   <div class="app-panel">
    <aside class="sidebar">
      <p class="side-label">Workspace</p>
      <nav>
        <a href="#identity">${ICONS.identity}Identity</a>
        <a href="#request" class="active">${ICONS.requests}Payment requests</a>
        <a href="#validate">${ICONS.validate}Validate address</a>
        <a href="#preflight">${ICONS.privacy}Privacy</a>
        <a href="#receipt">${ICONS.receipts}Receipts</a>
        <a href="#agent">${ICONS.developers}Developers</a>
        <a href="#status">${ICONS.status}Status</a>
      </nav>
      <div class="side-foot">
        <p class="pool-name">AnomaPay pool</p>
        <p class="pool-meta">BSC Mainnet · #56</p>
        <p class="side-note">Settlement is gated on Heliax backend credentials. The identity, request and
        verification layers run today, in your browser.</p>
      </div>
    </aside>

    <div class="main-col">
      <section class="panel" id="identity">
        <h2>Receiving identity</h2>
        <p class="lede">Created locally with the official AnomaPay SDK
        (<span class="mono">createUserKeyring</span>, then <span class="mono">getPayAddressFromKeyring</span>).
        The Pay Address is safe to share. It encodes only public keys.</p>
        <div class="note">
          <p><b>Private material stays in this browser tab.</b> Your keyring is kept only in
          <span class="mono">sessionStorage</span>, cleared when the tab closes. It is never uploaded and
          never goes into payment links. MuteTill never asks for a seed phrase or wallet signature.</p>
        </div>
        <div class="row">
          <button id="btn-create-identity">Create Pay Address</button>
          <button id="btn-forget" class="secondary hidden">Forget identity</button>
          <span class="small" id="identity-note"></span>
        </div>
        <div id="identity-out" class="hidden">
          <label>Your AnomaPay Pay Address</label>
          <div class="box mono" id="my-address"></div>
          <div class="row"><button id="btn-copy-address" class="secondary">Copy address</button></div>
        </div>
      </section>

      <section class="panel" id="request">
        <div class="panel-head-row">
          <h2>New payment request</h2>
          <span class="pool-tag">Pool: AnomaPay v1</span>
        </div>
        <p class="lede">Generate a payment-request link and scannable QR code. Amount, token, note and
        expiry are encoded into the link fragment (<span class="mono">#/pay/…</span>), which browsers
        never send to a server.</p>
        <div class="grid2">
          <div>
            <label for="f-address">Recipient Pay Address</label>
            <input id="f-address" placeholder="Create an identity above, or paste a Pay Address" autocomplete="off" />
            <div class="field-row">
              <div>
                <label for="f-amount">Amount</label>
                <input id="f-amount" inputmode="decimal" placeholder="25.00" autocomplete="off" />
              </div>
              <div>
                <label for="f-token">Token</label>
                <select id="f-token"><option>USDT</option><option>USDC</option></select>
              </div>
            </div>
            <p class="hint">BNB Smart Chain. Amounts up to 6 decimal places.</p>
            <label for="f-note">Note <span class="muted">(optional)</span></label>
            <input id="f-note" placeholder="Research report, December" autocomplete="off" />
            <p class="hint">Shown to whoever holds the link. Maximum 140 characters.</p>
            <label for="f-expiry">Expires in</label>
            <select id="f-expiry">
              <option value="3600000">1 hour</option><option value="86400000">24 hours</option>
              <option value="604800000" selected>7 days</option><option value="2592000000">30 days</option>
            </select>
            <div class="row"><button id="btn-build">Generate request link</button>
            <span class="side-note-inline">No transaction is created here</span></div>
            <p class="small danger-text" id="build-error"></p>
          </div>
          <div class="link-panel">
            <div class="link-panel-head">
              <span class="link-panel-title">Generated payment link</span>
              <span class="link-status" id="link-status">Waiting</span>
            </div>
            <div class="placeholder" id="request-placeholder">
              <p class="placeholder-title">No request yet</p>
              <p>Your payment link, QR code and preview will appear here.</p>
            </div>
            <div id="request-out" class="hidden">
              <div class="qr"><img id="request-qr" alt="QR code for the payment-request link" /></div>
              <p class="request-summary" id="request-summary"></p>
              <div class="link-field">
                <div class="box mono" id="request-link"></div>
                <button id="btn-copy-link" class="secondary">Copy</button>
              </div>
              <p class="link-note">Details live in the link fragment, not on a server. Shielded settlement
              runs through AnomaPay once Heliax backend credentials are available.</p>
              <div class="row">
                <button id="btn-open-link" class="secondary">Preview as payer</button>
              </div>
              <label class="switch">
                <input type="checkbox" id="toggle-redacted" /> Show public view
              </label>
              <div class="preview" id="request-preview"></div>
            </div>
          </div>
        </div>
      </section>

      <section class="panel" id="validate">
        <h2>Validate a Pay Address</h2>
        <p class="lede">Paste any AnomaPay Pay Address. MuteTill runs the SDK's
        <span class="mono">isValidPayAddress</span> and <span class="mono">decodePayAddress</span>
        (135-byte format, CRC32 checksum) and shows truncated fingerprints of the decoded public keys.
        A quick check against typos and look-alike addresses before you pay.</p>
        <label for="v-address">Pay Address to check</label>
        <input id="v-address" placeholder="Paste a Pay Address" autocomplete="off" />
        <div class="row"><button id="btn-validate">Validate with SDK</button></div>
        <div id="validate-out" class="out"></div>
      </section>

      <section class="panel" id="preflight">
        <h2>What stays private</h2>
        <p class="lede">A normal BEP-20 transfer is a public record. An AnomaPay shielded transfer hides
        the middle of the payment. The edges, depositing in and withdrawing out, and the pool's total
        balance stay public.</p>
        <div class="table-wrap"><table>
          <thead><tr><th>What an observer learns</th><th>Public BEP-20 transfer</th><th>AnomaPay shielded transfer</th></tr></thead>
          <tbody>
            <tr><td>Sender</td><td>Public wallet address</td><td>Hidden inside the shielded pool</td></tr>
            <tr><td>Receiver</td><td>Public wallet address</td><td>Hidden. Only a Pay Address is shared off-chain</td></tr>
            <tr><td>Amount</td><td>Exact amount, permanently</td><td>Encrypted resource. Amount not public</td></tr>
            <tr><td>Timing and linkability</td><td>Timestamp and full history graph</td><td>Transfers unlinkable to identities on-chain*</td></tr>
            <tr><td>Balance</td><td>Anyone can total your wallet</td><td>Shielded balance visible only to the owner</td></tr>
            <tr><td>Deposit (mint) edge</td><td class="muted">—</td><td>Public: a wallet funded the pool, and how much</td></tr>
            <tr><td>Withdraw (burn) edge</td><td class="muted">—</td><td>Public: a wallet received from the pool, and how much</td></tr>
            <tr><td>Pool total</td><td class="muted">—</td><td>Public: aggregate pool balance is on-chain</td></tr>
          </tbody>
        </table></div>
        <p class="small">* Practical privacy still depends on behaviour. Depositing and withdrawing the same
        odd amount minutes apart can be correlated by an observer, and the AnomaPay backend and indexer
        operators see the metadata needed to prove and route transfers. Shielded is not invisible. It removes
        the public link between payer, payee and amount inside the pool.</p>
      </section>

      <section class="panel" id="receipt">
        <h2>Disclosure receipts</h2>
        <p class="lede">For the request you built above, generate per-field salted SHA-256 commitments.
        Share the commitments publicly. Later, reveal one field, for example the amount to an auditor,
        without exposing the note, recipient or expiry. This is a local commitment, not an on-chain proof.</p>
        <div class="row">
          <button id="btn-receipt">Create receipt for current request</button>
          <button id="btn-download-receipt" class="secondary hidden">Download receipt JSON</button>
        </div>
        <div id="receipt-out" class="out"></div>
        <h3>Verify a revealed field</h3>
        <label for="r-json">Receipt JSON <span class="muted">(public commitments are enough)</span></label>
        <textarea id="r-json" placeholder='{"type":"mutetill-receipt", …}'></textarea>
        <div class="grid2 even">
          <div><label for="r-field">Field</label>
            <select id="r-field">${RECEIPT_FIELDS.map((f) => `<option>${f}</option>`).join("")}</select></div>
          <div><label for="r-value">Revealed value</label><input id="r-value" autocomplete="off" /></div>
        </div>
        <label for="r-salt">Salt for that field <span class="muted">(from the receipt's private reveals)</span></label>
        <input id="r-salt" class="mono" autocomplete="off" />
        <div class="row"><button id="btn-verify" class="secondary">Verify reveal</button>
        <span id="verify-out" class="small"></span></div>
      </section>

      <section class="panel" id="agent">
        <h2>For agents</h2>
        <p class="lede">MuteTill requests are plain JSON in a URL fragment, so any AI agent can create or
        parse them without an account or API key. Current request as machine-readable JSON:</p>
        <pre id="agent-json" class="mono">Build a request to see its JSON here.</pre>
        <div class="row"><button id="btn-copy-json" class="secondary">Copy JSON</button>
        <button id="btn-copy-snippet" class="secondary">Copy agent snippet</button></div>
        <h3>Drop-in instruction for an AI agent</h3>
        <pre id="agent-snippet" class="mono"></pre>
      </section>

      <section class="panel" id="status">
        <h2>Status and limits</h2>
        <dl class="kv">
          <dt>Real today <span class="tag">Live</span></dt>
          <dd>The official <span class="mono">${SDK_PACKAGE}@${SDK_VERSION}</span> running in your browser:
          WASM init (<span class="mono">initSdk</span>), keyring creation, Pay Address generation, validation
          and decoding. Payment-request links, QR codes, public-view preview, privacy comparison and local
          disclosure receipts.</dd>
          <dt>Gated <span class="tag">Awaiting access</span></dt>
          <dd>Shielded settlement: mint (Permit2 deposit), private transfer, then burn (withdraw). Anoma's
          build guide lists backend, indexer and Envio access as a prerequisite granted by Heliax
          (<a href="https://docs.anoma.net/build-simple-app" target="_blank" rel="noreferrer">docs.anoma.net/build-simple-app</a>).
          Without those credentials, and a funded BNB Smart Chain wallet, no app can complete a shielded send.
          The pay button is disabled rather than faked. No transaction hashes are simulated anywhere.</dd>
          <dt>Hackathon</dt>
          <dd>BNB Chain Privacy Hackathon, AnomaPay track “Onchain Privacy Made Easy” ($10,000 pool).
          Submissions close 2027-01-15 23:59 UTC. Built with LLM assistance, which the track explicitly welcomes.</dd>
          <dt>Never</dt>
          <dd>No wallet connection, no signatures, no seed phrases, no custody, and no real-money
          transactions in this demo.</dd>
        </dl>
      </section>
    </div>
   </div>
  </section>
</main>

<footer>
  <div class="footer-inner">
    <div class="footer-brand">
      <span class="brand">MuteTill</span>
      <p>Private payment requests for AI agents and creators, settled on BNB Smart Chain.</p>
    </div>
    <div>
      <h4>Product</h4>
      <a href="#request">Payment requests</a>
      <a href="#preflight">Shielded pool</a>
      <a href="#receipt">Receipts</a>
      <a href="#status">Network status</a>
    </div>
    <div>
      <h4>Developers</h4>
      <a href="#agent">Agent interface</a>
      <a href="https://docs.anoma.net/build-simple-app" target="_blank" rel="noreferrer">AnomaPay documentation</a>
      <a href="https://github.com/elationbylament/mutetill" target="_blank" rel="noreferrer">GitHub</a>
    </div>
    <div>
      <h4>Security</h4>
      <a href="#preflight">Privacy model</a>
      <a href="#validate">Validate an address</a>
      <a href="#status">Status and limits</a>
    </div>
  </div>
  <div class="footer-bottom">
    <div class="footer-bottom-inner">
      <span>© 2026 MuteTill. Settled through the AnomaPay shielded pool on BNB Smart Chain.</span>
      <span class="chain">Chain ID 56 · Non-custodial</span>
    </div>
    <p class="footer-legal">MuteTill is an open-source hackathon prototype (MIT), built with LLM assistance
    for the BNB Chain Privacy Hackathon, AnomaPay track. Not affiliated with Anoma or BNB Chain. Shielded
    settlement is gated on Heliax backend credentials; nothing here moves funds. Verify Pay Addresses
    before paying anyone. A valid format does not prove a recipient is trustworthy.</p>
  </div>
</footer>`;

const AGENT_SNIPPET = `// MuteTill agent snippet — create & parse private payment requests.
// A request is JSON, base64url-encoded into a URL fragment: #/pay/<payload>
// Fragment data is never sent to a server. Settlement runs on AnomaPay
// (shielded, BNB Smart Chain) once Heliax backend credentials are available.

function mutetillLink(baseUrl, { payAddress, amount, token = "USDT", note = "", ttlMs = 86400000 }) {
  const req = { v: 1, id: "mt_" + [...crypto.getRandomValues(new Uint8Array(9))]
      .map(b => b.toString(16).padStart(2, "0")).join(""),
    chain: "bsc", payAddress, amount: String(amount), token, note,
    createdAt: Date.now(), expiresAt: Date.now() + ttlMs };
  const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(req))))
    .replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, "");
  return baseUrl + "#/pay/" + b64;
}

function parseMutetillLink(url) {
  const payload = new URL(url).hash.replace("#/pay/", "");
  const bin = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))));
}`;
$("#agent-snippet").textContent = AGENT_SNIPPET;

// --- wiring -----------------------------------------------------------------

async function copyText(text: string, btn: HTMLButtonElement) {
  try {
    await navigator.clipboard.writeText(text);
    const old = btn.textContent; btn.textContent = "Copied";
    setTimeout(() => { btn.textContent = old; }, 1400);
  } catch { btn.textContent = "Copy failed — select manually"; }
}

function showIdentity(address: string) {
  myPayAddress = address;
  $("#my-address").textContent = address;
  $("#identity-out").classList.remove("hidden");
  $("#btn-forget").classList.remove("hidden");
  ($("#f-address") as HTMLInputElement).value = address;
  $("#identity-note").textContent = "Identity ready for this tab session.";
}

async function initSdkStatus() {
  try {
    await loadSdk();
    $("#sdk-dot").className = "dot ok";
    $("#sdk-status").innerHTML = `SDK <b>${SDK_PACKAGE}@${SDK_VERSION}</b> initialized (WASM)`;
    const restored = await restoreIdentity().catch(() => null);
    if (restored) showIdentity(restored.payAddress);
  } catch (e) {
    $("#sdk-dot").className = "dot err";
    $("#sdk-status").textContent = `SDK failed to load: ${e instanceof Error ? e.message : String(e)}`;
  }
}

$("#btn-create-identity").addEventListener("click", async (ev) => {
  const btn = ev.currentTarget as HTMLButtonElement;
  btn.disabled = true; btn.textContent = "Creating…";
  try {
    const id = await createIdentity();
    showIdentity(id.payAddress);
    btn.textContent = "Create a new Pay Address";
  } catch (e) {
    $("#identity-note").textContent = `Failed: ${e instanceof Error ? e.message : String(e)}`;
    btn.textContent = "Create Pay Address";
  } finally { btn.disabled = false; }
});

$("#btn-forget").addEventListener("click", () => {
  forgetIdentity();
  myPayAddress = null;
  $("#identity-out").classList.add("hidden");
  $("#btn-forget").classList.add("hidden");
  ($("#f-address") as HTMLInputElement).value = "";
  $("#identity-note").textContent = "Identity forgotten. The keyring is gone from this tab.";
});

$("#btn-copy-address").addEventListener("click", (ev) => {
  if (myPayAddress) void copyText(myPayAddress, ev.currentTarget as HTMLButtonElement);
});

function requestLink(req: PaymentRequest): string {
  return `${location.origin}${location.pathname}${encodeFragment(req)}`;
}

function renderPreview(req: PaymentRequest, redacted: boolean) {
  const expiry = new Date(req.expiresAt).toLocaleString();
  const row = (k: string, v: string) => `<div class="inv-row"><span>${k}</span><span class="inv-val">${v}</span></div>`;
  $("#request-preview").innerHTML = redacted
    ? `<p class="preview-title">Public view</p>
       ${row("Amount", `<span class="mono">Hidden</span>`)}
       ${row("Recipient", `<span class="mono">${esc(maskMiddle(req.payAddress))}</span>`)}
       ${row("Note", `<span class="mono">Hidden</span>`)}
       ${row("Expires", esc(expiry))}
       <p class="small">What anyone without the link sees. Details live only in the link fragment held by payer and payee.</p>`
    : `<p class="preview-title">Request details</p>
       ${row("Amount", `<b class="tnum">${esc(req.amount)} ${esc(req.token)}</b> <span class="muted">BNB Smart Chain</span>`)}
       ${row("Recipient", `<span class="mono">${esc(maskMiddle(req.payAddress, 10))}</span>`)}
       ${row("Note", esc(req.note || "—"))}
       ${row("Expires", esc(expiry))}
       ${row("Request ID", `<span class="mono">${esc(req.id)}</span>`)}
       <p class="small">Visible to whoever holds the link.</p>`;
}

$("#btn-build").addEventListener("click", async () => {
  const err = $("#build-error"); err.textContent = "";
  try {
    const address = ($("#f-address") as HTMLInputElement).value.trim();
    if (!(await isValidPayAddress(address)))
      throw new Error("Recipient is not a valid AnomaPay Pay Address (SDK check failed). Create an identity first, or paste a valid address.");
    const req = buildRequest({
      payAddress: address,
      amount: ($("#f-amount") as HTMLInputElement).value,
      token: ($("#f-token") as HTMLSelectElement).value as TokenSymbol,
      note: ($("#f-note") as HTMLInputElement).value,
      expiresAt: Date.now() + Number(($("#f-expiry") as HTMLSelectElement).value),
    });
    currentRequest = req;
    currentReceipt = null;
    $("#receipt-out").innerHTML = "";
    $("#btn-download-receipt").classList.add("hidden");
    const link = requestLink(req);
    $("#request-link").textContent = link;
    ($("#request-qr") as HTMLImageElement).src =
      await QRCode.toDataURL(link, { width: 380, margin: 1, errorCorrectionLevel: "M" });
    $("#request-out").classList.remove("hidden");
    $("#request-placeholder").classList.add("hidden");
    const days = Math.round((req.expiresAt - req.createdAt) / 86400000);
    $("#request-summary").textContent =
      `${req.amount} ${req.token} · BNB Smart Chain · ${days >= 1 ? `${days} day${days > 1 ? "s" : ""}` : "under a day"}`;
    const ls = $("#link-status"); ls.textContent = "Ready"; ls.classList.add("ready");
    renderPreview(req, ($("#toggle-redacted") as HTMLInputElement).checked);
    $("#agent-json").textContent = JSON.stringify(req, null, 2);
  } catch (e) {
    err.textContent = e instanceof Error ? e.message : String(e);
  }
});

$("#toggle-redacted").addEventListener("change", (ev) => {
  if (currentRequest) renderPreview(currentRequest, (ev.target as HTMLInputElement).checked);
});
$("#btn-copy-link").addEventListener("click", (ev) => {
  if (currentRequest) void copyText(requestLink(currentRequest), ev.currentTarget as HTMLButtonElement);
});
$("#btn-open-link").addEventListener("click", () => {
  if (currentRequest) { location.hash = encodeFragment(currentRequest); void renderPayView(); }
});
$("#btn-copy-json").addEventListener("click", (ev) => {
  void copyText($("#agent-json").textContent ?? "", ev.currentTarget as HTMLButtonElement);
});
$("#btn-copy-snippet").addEventListener("click", (ev) => {
  void copyText(AGENT_SNIPPET, ev.currentTarget as HTMLButtonElement);
});

$("#btn-validate").addEventListener("click", async () => {
  const out = $("#validate-out");
  const address = ($("#v-address") as HTMLInputElement).value.trim();
  out.innerHTML = `<div class="box small">Checking with the SDK…</div>`;
  try {
    if (!(await isValidPayAddress(address))) {
      out.innerHTML = `<div class="box bad"><b>Invalid Pay Address.</b> The SDK rejected this string
        (wrong length, encoding, or CRC32 checksum). Do not pay it — ask the recipient to re-send their address.</div>`;
      return;
    }
    const keys = await decodePayAddress(address);
    const [a, d, e, n] = await Promise.all([
      fingerprint(keys.authorityPublicKey), fingerprint(keys.discoveryPublicKey),
      fingerprint(keys.encryptionPublicKey), fingerprint(keys.nullifierKeyCommitment),
    ]);
    out.innerHTML = `<div class="box good"><b>Valid AnomaPay Pay Address</b> (SDK-verified, 135-byte format).
      Decoded public-key fingerprints:
      <dl class="kv">
        <dt>Authority key</dt><dd class="mono">${a}</dd>
        <dt>Discovery key</dt><dd class="mono">${d}</dd>
        <dt>Encryption key</dt><dd class="mono">${e}</dd>
        <dt>Nullifier commitment</dt><dd class="mono">${n}</dd>
      </dl>
      <span class="small">Format validity only — it does not prove who owns this address. Confirm it with the
      recipient over a channel you trust.</span></div>`;
  } catch (e) {
    out.innerHTML = `<div class="box bad">Validation failed: ${esc(e instanceof Error ? e.message : String(e))}</div>`;
  }
});

$("#btn-receipt").addEventListener("click", async () => {
  const out = $("#receipt-out");
  if (!currentRequest) {
    out.innerHTML = `<div class="box warn">Build a payment request first, in the section above.</div>`;
    return;
  }
  currentReceipt = await createReceipt(currentRequest);
  const rows = RECEIPT_FIELDS.map((f) =>
    `<tr><td class="mono">${f}</td><td class="mono">${esc(currentReceipt!.commitments[f].slice(0, 24))}…</td></tr>`).join("");
  out.innerHTML = `<div class="box"><b>Receipt created</b> for request <span class="mono">${esc(currentReceipt.requestId)}</span>.
    Public commitments (safe to share):
    <table><thead><tr><th>Field</th><th>Salted SHA-256 commitment</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="small">The downloaded JSON also contains the private <span class="mono">reveals</span> (value + salt per
    field). Keep that part secret; disclose one field at a time. Local commitment only — not an on-chain proof.</p></div>`;
  $("#btn-download-receipt").classList.remove("hidden");
  ($("#r-json") as HTMLTextAreaElement).value = JSON.stringify(
    { ...currentReceipt, reveals: undefined }, null, 2);
});

$("#btn-download-receipt").addEventListener("click", () => {
  if (!currentReceipt) return;
  const blob = new Blob([JSON.stringify(currentReceipt, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `mutetill-receipt-${currentReceipt.requestId}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

$("#btn-verify").addEventListener("click", async () => {
  const out = $("#verify-out");
  try {
    const receipt = parseReceiptJson(($("#r-json") as HTMLTextAreaElement).value);
    const field = ($("#r-field") as HTMLSelectElement).value as ReceiptField;
    const value = ($("#r-value") as HTMLInputElement).value;
    const salt = ($("#r-salt") as HTMLInputElement).value.trim();
    const ok = await verifyReveal(receipt.commitments, field, value, salt);
    out.innerHTML = ok
      ? `<span style="color:var(--accent)"><b>Verified.</b> “${esc(field)} = ${esc(value)}” matches the commitment; other fields stay hidden.</span>`
      : `<span style="color:var(--danger)"><b>No match.</b> Value, salt, or field does not fit this receipt's commitment.</span>`;
  } catch (e) {
    out.innerHTML = `<span style="color:var(--danger)">${esc(e instanceof Error ? e.message : String(e))}</span>`;
  }
});

// --- payer view (#/pay/…) ----------------------------------------------------

async function renderPayView() {
  const view = $("#pay-view");
  if (!location.hash.startsWith("#/pay/")) { view.classList.add("hidden"); return; }
  view.classList.remove("hidden");
  view.innerHTML = `<div class="invoice"><div class="invoice-body"><h2>Payment request</h2><p class="lede">Decoding link and verifying the Pay Address with the SDK…</p></div></div>`;
  view.scrollIntoView({ behavior: "smooth", block: "start" });
  let req: PaymentRequest;
  try {
    req = decodeFragment(location.hash);
  } catch (e) {
    view.innerHTML = `<div class="invoice"><div class="invoice-body"><h2>Payment request</h2><div class="box bad"><b>Broken link.</b>
      ${esc(e instanceof Error ? e.message : String(e))} Ask the requester for a fresh MuteTill link.</div></div></div>`;
    return;
  }
  const validAddress = await isValidPayAddress(req.payAddress).catch(() => false);
  const expired = isExpired(req);
  const row = (k: string, v: string) => `<div class="inv-row"><span>${k}</span><span class="inv-val">${v}</span></div>`;
  view.innerHTML = `
    <div class="invoice">
      <div class="invoice-head">
        <span class="invoice-id">${esc(req.id)}</span>
        <span class="status-tag${expired ? " expired" : ""}"><span class="dot"></span>${expired ? "Expired" : "Awaiting payment"}</span>
      </div>
      <div class="invoice-body">
        <p class="pay-lede">Someone is asking to be paid privately via AnomaPay on BNB Smart Chain.
        These details came from the link fragment. They were never sent to a server.</p>
        <div class="amount-row"><span>Amount due</span>
          <span class="amount-due">${esc(req.amount)} <span>${esc(req.token)}</span></span></div>
        ${row("Note", esc(req.note || "—"))}
        ${row("Recipient", `<span class="mono">${esc(maskMiddle(req.payAddress, 10))}</span>`)}
        ${row("Address check", validAddress
          ? "Pay Address format verified by the AnomaPay SDK"
          : "<b class='danger-text'>Pay Address failed SDK validation. Do not pay.</b>")}
        ${row("Network", "BNB Smart Chain")}
        ${row("Expires", esc(new Date(req.expiresAt).toLocaleString()) + (expired ? " — expired, ask for a new link" : ""))}
        <div class="note">
          <p><b>Paying publicly would expose</b> your wallet, the recipient's wallet, the exact amount and the
          time, permanently, to anyone. <b>A shielded AnomaPay payment hides</b> sender, receiver and amount
          inside the pool. Deposit and withdraw edges and pool totals remain public. See
          <a href="#preflight">what stays private</a>.</p>
        </div>
        <div class="row">
          <button disabled title="Settlement is gated on Heliax credentials">Pay privately (settlement gated)</button>
          <a href="#status" class="small">Why is this disabled?</a>
        </div>
        <p class="small">Completing a shielded payment needs AnomaPay backend and indexer access issued
        by Heliax, plus a funded BNB Smart Chain wallet. MuteTill does not fake this step. When credentials are
        available, this button runs mint, then a shielded transfer to the Pay Address above. Until then, no funds move
        and nothing here is a transaction.</p>
      </div>
      <div class="public-strip">
        <span class="ps-label">${ICONS.eyeOff}Public view:</span>
        <span class="ps-val">Amount hidden, Recipient hidden</span>
      </div>
    </div>`;
}

window.addEventListener("hashchange", () => { void renderPayView(); });
void initSdkStatus();
void renderPayView();

// Sidebar scrollspy: plain active state, no decoration.
{
  const links = new Map(
    [...document.querySelectorAll<HTMLAnchorElement>(".sidebar nav a")]
      .map((a) => [a.getAttribute("href")!.slice(1), a]),
  );
  const spy = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      links.forEach((a) => a.classList.remove("active"));
      links.get(e.target.id)?.classList.add("active");
    }
  }, { rootMargin: "-30% 0px -60% 0px" });
  links.forEach((_, id) => { const el = document.getElementById(id); if (el) spy.observe(el); });
}
