# CareLedger

An offline simulation of **Securing Transactions Using Digital Signatures**, the healthcare records and claims scenario by Nagesh Honrao.

## Run a case

Open **index.html** in Chrome or Edge. Keep the folder together when copying it. All scripts load locally. There is no server, installation, wallet extension or account to set up.

Choose **Run demo** for automatic playback. To go at your own pace, use **Sign & verify**, inspect the signed fields if you wish, then select **Finalize block**. Each step creates one block.

1. The regulator registers the selected hospital or lab.
2. The patient grants that provider access for 24 simulated hours.
3. The provider encrypts a fictional record and signs its hash and storage reference.
4. The provider submits a claim. You can change the default 2,500 credits to any whole amount from 1 to 100,000.
5. The insurer approves the claim and credits the provider's available balance.
6. The provider withdraws the balance. The amount moves from **Available** to **Paid**.

## Experiments

| Try this | Expected result |
| --- | --- |
| Switch two validators offline before finalizing. | The block stays pending. Reconnect one and finalize the same transaction. |
| Open **Audit trail** and inspect a block. | You can see the signer, signature, signed fields, linked hashes and validator votes. **Verify chain** checks the stored history. |
| After step 3, choose **Decrypt as provider** in the audit trail. | The registry decrypts the file and compares its salted hash with the signed reference. |
| Revoke consent and finalize, or advance the clock by 24 hours. | The registry denies decryption until the patient grants access again. An already approved payment remains payable. |
| Open **Security tests** and run each example. | Altered consent, replay, a wrong signer, expired access, an edited block and a second withdrawal are rejected in separate test cases. |

**Reset**, refreshing or closing the tab discards the case and all temporary keys. Use fictional data only.

## How it works

The interface uses plain HTML, CSS and JavaScript. `app.js` runs the demonstration and test cases. `ledger.js` handles transactions, consent, balances, signatures and the encrypted in-memory vault.

- The bundled [ethers.js](https://docs.ethers.org/v6/) library (6.15.0, MIT license in `vendor/`) handles secp256k1 signatures, [EIP-712 typed messages](https://eips.ethereum.org/EIPS/eip-712) and Keccak-256 hashing. Each role has its own increasing transaction number (nonce).
- The browser's Web Crypto API encrypts the record with AES-256-GCM and wraps the encryption key with RSA-OAEP. The block contains a salted hash and opaque reference alongside transaction metadata. The medical note stays in the separate vault.
- A single browser tab models a registry and four validators. At least three distinct validator signatures are required to append a block. This illustrates the voting threshold from the report. It omits Besu nodes, independent network messages, QBFT rounds, Solidity execution and real payments.
- The clock advances one second per finalized block or 24 hours when requested. Playback speed does not measure network performance. Consent controls future reads in the demo. It cannot erase copies already read by a recipient. All roles share one browser environment, so this is unsuitable for real patient data.
