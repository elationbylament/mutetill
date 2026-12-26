// Real AnomaPay SDK layer — lazy-loaded so the page renders before WASM arrives.
// Only the LOCAL identity/address surface of @anomaorg/anoma-app-sdk@2.0.1 is used.
// Shielded settlement (mint → transfer → burn) needs Heliax-issued backend /
// indexer / Envio credentials and funded mainnet wallets; it is NOT faked here.

export const SDK_PACKAGE = "@anomaorg/anoma-app-sdk";
export const SDK_VERSION = "2.0.1";

type Sdk = typeof import("@anomaorg/anoma-app-sdk");

let sdkPromise: Promise<Sdk> | null = null;
let initialized = false;

export async function loadSdk(): Promise<Sdk> {
  if (!sdkPromise) {
    sdkPromise = (async () => {
      const sdk = await import("@anomaorg/anoma-app-sdk");
      if (!initialized) {
        // initSdk is arm-bindings' WASM initializer re-exported by the SDK.
        await (sdk.initSdk as () => Promise<unknown> | unknown)();
        initialized = true;
      }
      return sdk;
    })();
    // Allow retry after a failed load (e.g. transient network error).
    sdkPromise.catch(() => { sdkPromise = null; initialized = false; });
  }
  return sdkPromise;
}

export interface Identity {
  payAddress: string;
}

const STORAGE_KEY = "mutetill:keyring-json";

/** Create a fresh keyring in-browser, persist ONLY to sessionStorage. */
export async function createIdentity(): Promise<Identity> {
  const sdk = await loadSdk();
  const keyring = sdk.createUserKeyring();
  const payAddress = sdk.getPayAddressFromKeyring(keyring);
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(sdk.toUserKeyringJson(keyring)));
  } catch {
    // sessionStorage unavailable (private mode etc.) — identity still usable this page-view.
  }
  return { payAddress };
}

/** Restore identity from sessionStorage if present; null otherwise. */
export async function restoreIdentity(): Promise<Identity | null> {
  let raw: string | null = null;
  try { raw = sessionStorage.getItem(STORAGE_KEY); } catch { return null; }
  if (!raw) return null;
  const sdk = await loadSdk();
  const keyring = sdk.fromUserKeyringJson(JSON.parse(raw));
  return { payAddress: sdk.getPayAddressFromKeyring(keyring) };
}

export function forgetIdentity(): void {
  try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* noop */ }
}

export async function isValidPayAddress(address: string): Promise<boolean> {
  const sdk = await loadSdk();
  try {
    return sdk.isValidPayAddress(address.trim());
  } catch {
    return false;
  }
}

export interface DecodedPayAddress {
  authorityPublicKey: Uint8Array;
  discoveryPublicKey: Uint8Array;
  encryptionPublicKey: Uint8Array;
  nullifierKeyCommitment: Uint8Array;
}

export async function decodePayAddress(address: string): Promise<DecodedPayAddress> {
  const sdk = await loadSdk();
  const keys = sdk.decodePayAddress(address.trim());
  return {
    authorityPublicKey: keys.authorityPublicKey,
    discoveryPublicKey: keys.discoveryPublicKey,
    encryptionPublicKey: keys.encryptionPublicKey,
    nullifierKeyCommitment: keys.nullifierKeyCommitment,
  };
}
