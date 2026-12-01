# TTD WhatsApp Bridge (Shared Local Mac Sender)

Single lightweight localhost bridge shared by all 12 TTD Fast-Book Chrome profiles.
Zero Chrome WhatsApp Web tabs needed.

## Setup (One-Time)
1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the bridge:
   ```bash
   npm start
   ```
3. Copy the `X-TTD-Bridge-Token` printed once on startup (or retrieve later with `npm run token`) and paste it into the **WhatsApp Bridge** section of the Chrome extension popup.
4. Scan the terminal QR with **WhatsApp -> Linked Devices -> Link a Device** *(use a dedicated/spare SIM if available, since Baileys is an unofficial client)*.

## Tests
```bash
npm test
```
