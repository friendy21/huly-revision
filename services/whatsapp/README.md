# WhatsApp Business integration

This service provides the WhatsApp Business integration for Auraplex / Flow Workspace.

## Current progress

Steps 1 to 4 are done: connection management, receiving, replying, message status, the 24-hour window and template messages. You can now use the local simulator to send customer messages, match or create contacts automatically, and notify the person who connected the integration and colleagues who follow the contact.

The WhatsApp message window under a contact supports text replies. When the customer's last message is more than 24 hours old (or the customer has never sent a message), only approved templates can be sent. Step 5 (connecting to the real Meta API) will follow once an account is available.

## For users: the 24-hour rule and template messages

This is an official WhatsApp (Meta) rule, not a Flow Workspace limitation, and it cannot be bypassed.

**When can I type freely?**
Within 24 hours after the customer's last message to you, you can reply with any text, as in a normal chat, including copy and paste. Replies in this period are free (the first 1000 per number per month; Meta's official pricing applies).

**When can I only send templates?**
- The customer's last message is more than 24 hours old;
- Or the customer has never sent you a message (you want to start the conversation).

In both cases plain text cannot be sent and Meta rejects it (error code 131047). You can only send **templates written in advance in Meta's tools and approved**. So templates are not a typing shortcut; at those times they are the only way to get a message through. Common uses: following up with existing customers, shipping notices, payment reminders, appointment confirmations. Meta **charges per template message**.

As soon as the customer replies, the 24-hour window opens again and you can type normally.

**How do I send a template?**
1. Open the contact, click the WhatsApp icon, then click the → arrow to the right of the number to open the conversation window.
2. The bottom of the window says that only approved template messages can be sent. Pick one under "Choose a template".
3. The blanks in the template ({{1}}, {{2}}…) appear as "Variable 1", "Variable 2". Fill them in to match the template. For example, if the template is "Hello {{1}}, there is new information about {{2}}, the product you asked about.", enter the salutation (Mr Wang) in variable 1 and the product name (A1 labelling machine) in variable 2. The preview below shows what the customer will receive.
4. Click Send. The message is labelled "Template · template name".

**Is anything saved?**
- The templates themselves live in Meta's tools and are always available to choose.
- The variable values are cleared after sending and must be filled in again next time.
- Sent messages stay in the conversation history.

**Where are templates created?**
In Meta's WhatsApp Manager. They appear in Flow Workspace only after approval. Each variable needs a sample value (for example "Mr Wang"). This version supports variables in the body only; do not put variables in the template header or buttons, and do not use an image header, or the template will not appear in Flow Workspace's template list. Name templates after their purpose, for example followup_product or delivery_notice.

## Local trial, step 1

1. Open http://huly.local:8087 and enter an existing workspace.
2. Settings → Integrations → WhatsApp Business → Connect.
3. Enter 100001 as the Phone Number ID and 200001 as the WhatsApp Business Account ID.
4. Enter local-test-token as the access token (local testing only).
5. Click Connect. The card shows the number ID and "Access token saved on server".
6. Click Configure to see the webhook address. The token field is empty; saving it blank keeps the current token.
7. Click Disconnect to delete the connection record together with its server-side secret.

These IDs and the token are for local testing only.

## Local trial, step 2

Everything below runs on your own machine. Use the local Node.js and Docker Desktop, and keep Flow Workspace running.

To prepare the simulator configuration the first time, run the two lines below in PowerShell. An existing configuration is kept.

```powershell
cd "C:\Auraplex app\platform"
node services/whatsapp/mock/index.mjs setup --token local-test-token
```

local-test-token is for local testing only. The tool generates a random signing secret and verify token and writes them to dev/.env.whatsapp.local. That file is git-ignored and never committed. The access token on the integration page must match WHATSAPP_MOCK_TOKEN in that file.

Start the local Graph simulator and the WhatsApp service with one command.

```powershell
docker compose --project-directory dev -f dev/docker-compose.yaml -f dev/docker-compose.min.yaml -f services/whatsapp/mock/compose.mock.yaml up -d whatsapp-mock whatsapp
```

Then open Flow Workspace → Settings → Integrations. If it is not connected yet, enter 100001 as the Phone Number ID, 200001 as the WABA ID and local-test-token as the access token (local testing only).

To simulate a customer message, run this line.

```powershell
node services/whatsapp/mock/index.mjs send --phone 6588880002 --name "Test Customer" --text "Hello, I would like to know more about your products"
```

After "Local mock message submitted" appears, wait a few seconds and check it in either of two ways:

1. Inbox on the left → click the notification group title WhatsApp / 6588880002 to open the conversation directly. Clicking the "New WhatsApp message" text below it opens the customer profile first.
2. Contacts on the left → Person → find "Test Customer" → click the WhatsApp icon → click the right arrow next to the number to open the message window. You can also open the customer profile first and open it the same way.

Each run of send without --id creates a new test message.

If the number is not found, a new contact is created. An existing number still maps to its contact even with +, spaces, brackets or dashes, and keeps its original number value and name. Without a customer profile name, the contact is named after the number.

By default, notifications go to the person who connected the integration and to colleagues following the contact. Each person is notified once, and a user's in-app notification settings are respected. Opening a WhatsApp conversation marks its notifications as read.

### Checking duplicate pushes, bad signatures and unsupported types

```powershell
node services/whatsapp/mock/index.mjs send --phone 6588880002 --name "Test Customer" --text "Duplicate push test" --id wamid.local-repeat --repeat 2
node services/whatsapp/mock/index.mjs send --phone 6588880002 --name "Test Customer" --text "Bad signature test" --bad-signature
node services/whatsapp/mock/index.mjs send --phone 6588880002 --name "Test Customer" --text "Image placeholder test" --type image
```

The first line pushes twice but only one message should be stored. The second line should return HTTP 401 and nothing appears in Flow Workspace. The third line shows an "Unsupported message type" placeholder.

Optional parameters include --phone-number-id, --waba-id, --webhook, --id and --timestamp (seconds). To test another business number, first configure the matching Phone Number ID in the corresponding workspace. The simulator only pushes to this machine or local Docker services.

## Local trial, step 3

Start the simulator as in step 2 and stay connected. Go to Contacts → Person → Test Customer, click the WhatsApp icon, then click the arrow to the right of the number. You can also open it from the WhatsApp / number group title in Inbox.

Type text in "Reply to customer" at the bottom of the window and click "Send". The sent message appears on the right, and its status changes from Pending and Sending to Sent, to Delivered after about 1.5 seconds and to Read after about 3 seconds.

Run the command below in PowerShell from the repository root to see the number, text and message ID that the simulator actually received.

```powershell
node services/whatsapp/mock/index.mjs received
```

The simulator keeps only the latest 1000 accepted requests for inspection, and clears them on restart. Messages in Flow Workspace stay in the database.

To test failure messages, run the command below first, then go back to Flow Workspace and send a text.

```powershell
node services/whatsapp/mock/index.mjs error --mode token
```

The message should show Failed, the reason "The access token is invalid or expired" and error code 190. Afterwards restore normal operation and send a new text.

```powershell
node services/whatsapp/mock/index.mjs error --mode none
```

Duplicate queue notifications never send the same message twice. After a restart the service checks pending records and continues. When sending is interrupted for more than two minutes, a request times out or the confirmation is lost, the message shows a failure saying the result could not be confirmed; check whether the customer received it before sending a new one. To avoid duplicate messages to the customer, these messages are never resent automatically.

Regular members can read the connection status (without secrets) and reply. Connection parameters and tokens are still configured by administrators.

## Local trial, step 4

The 24 hours count from the customer's last incoming message; messages we send do not count. If the customer has never sent a message, only templates can be sent too.

1. Use the simulator to send a customer message from "25 hours ago". Use a new number, because the old number already has recent messages and its window is still open:

```powershell
node services/whatsapp/mock/index.mjs send --phone 6588880009 --name "Existing Customer" --text "About the product I asked about last time" --hours-ago 25
```

2. In Flow Workspace, open this contact's WhatsApp window. Instead of the text box, the bottom shows that more than 24 hours have passed and only approved template messages can be sent, with a template picker.
3. Choose product_followup_uk, fill in "Variable 1" and "Variable 2", and check the preview below. Click Send. The message is labelled "Template · product_followup_uk", and the status also updates to Read.
4. Run `node services/whatsapp/mock/index.mjs received` to see type template, the template name and the variables you entered.
5. Send a normal message from this number again (without --hours-ago). The window opens again and the bottom returns to the normal text box.

To test the window error (simulating Meta treating the window as expired):

```powershell
node services/whatsapp/mock/index.mjs error --mode window
```

Then send a plain text to a contact whose window is still open. It should show the send failure "The 24-hour reply window has passed. Use an approved template message." and error code 131047. Template messages are not affected. Run `error --mode none` afterwards to restore.

The simulator's template list has 5 templates: 3 can be sent, 1 is still under review (PENDING) and 1 has a variable in its header. The last two never appear in Flow Workspace's template picker, because this version only supports body variables ({{1}}, {{2}}…), not header variables, button variables, image headers or named variables.

To shorten the window temporarily for testing, set the environment variable WHATSAPP_REPLY_WINDOW_MINUTES on the whatsapp service (for example 2 for 2 minutes). Without it the window is 24 hours. Do not set it in production. The UI text still says "24 hours".

### Graph simulator

The local Graph API uses the mock version path and provides POST /mock/{phone_number_id}/messages and GET /mock/{waba_id}/message_templates. It returns fake message IDs, pushes delivered after about 1.5 seconds and read after 3 seconds, and signs every callback. It includes approved templates in two English locales (en_US and en_GB), one template under review and one template with a header variable. When a template is sent, the simulator checks the template name, language (132001) and variable count (132000) the way Meta does.

Switch the simulated errors for the checks in steps 3 and 4.

```powershell
node services/whatsapp/mock/index.mjs error --mode token
node services/whatsapp/mock/index.mjs error --mode window
node services/whatsapp/mock/index.mjs error --mode none
```

These mean a token error, a window error for plain text, and back to normal. You can also skip Docker and run node services/whatsapp/mock/index.mjs start in the foreground to start a plain Node simulator. Flow Workspace services in Docker should use the internal address provided by compose.mock.yaml.

The simulator self-test command is node --test services/whatsapp/mock/mock.test.mjs.

## Security and operation

- Before submitting, the browser encrypts the access token with RSA-OAEP-SHA256 + AES-256-GCM. The submitted form request carries only ciphertext.
- The private key exists only in the service process memory. The public key challenge is bound to the current account and workspace, expires after five minutes and can be used only once.
- The system random number generator is used even on local HTTP domains. Production still needs HTTPS to protect login credentials and prevent the public key from being replaced.
- While you type the token, it is briefly held in the password field and the encryption function's memory, and cleared after submitting. The server never returns the saved token to the browser, never writes it to frontend caches and never logs it.
- The access token is stored in the account service's integration secret. The regular integration record contains only phoneNumberId and wabaId.
- Only workspace owners, administrators or maintainers can configure it. A workspace allows only one number, and the same number cannot be connected to different workspaces.
- Step 1 runs a single WhatsApp service instance and serializes writes to avoid concurrent duplicate connections within the process. Running multiple instances needs a database unique constraint or a distributed lock.
- The health check is GET /health. A response of {"status":"ok"} means the service has started.
- The WhatsApp ChannelProvider moved to models/whatsapp and keeps its original ID. Existing Channel data keeps its original numbers and contacts.
- Every push first has its HMAC-SHA256 signature checked against the raw request body. A bad signature returns 401. Webhook verification requires subscribe mode and a matching verify token.
- Before returning 200, a push is first written to the whatsapp_events volume. It is written to Flow Workspace in the background, with at most 5 attempts, usually 5 seconds apart. The attempt count is stored in the file name and keeps counting after a restart. After the limit, the file moves to /var/lib/whatsapp/inbox/failed, its content is kept and the file name is logged once, and it is not retried automatically. Corrupt files are quarantined the same way while other pushes continue. Messages, contacts and notifications are committed in one batch, and messages use a fixed ID derived from the business number and wamid, so duplicate pushes are never stored twice.
- To investigate failed pushes, run docker exec dev-whatsapp-1 ls /var/lib/whatsapp/inbox/failed. After fixing the cause (such as the workspace), an administrator can copy selected files back to the inbox root to retry them, keeping the originals in failed; do not just empty the folder.
- Pending pushes are temporary transport records, and their files are removed after success. Business data always lives in the Flow Workspace data model. Keep this volume in backups to avoid losing pushes that have not finished.

## Configuration

| Environment variable | Purpose |
|---|---|
| ACCOUNTS_URL | Internal address of the account service |
| SECRET | Flow Workspace service authentication secret, injected by the deployment environment |
| PORT | Port of this service, 8098 by default |
| WHATSAPP_PUBLIC_URL | Address of this service reachable from the browser; the webhook address appends /webhook |
| WHATSAPP_ALLOWED_ORIGINS | Allowed web origins, comma-separated |
| WHATSAPP_GRAPH_URL | Graph API address, https://graph.facebook.com by default; the local configuration points to the simulator |
| WHATSAPP_GRAPH_VERSION | Required. Use mock locally; in production choose a supported version from Meta's official documentation at integration time |
| WHATSAPP_APP_SECRET | Webhook signature check; keep it in the server environment only |
| WHATSAPP_VERIFY_TOKEN | Webhook verification; keep it in the server environment only |
| WHATSAPP_REPLY_WINDOW_MINUTES | Local testing only: shortens the 24-hour window, in minutes, at most 1440. Do not set it in production |
| WHATSAPP_INBOX_DIR | Directory for pending pushes, /var/lib/whatsapp/inbox by default |
| QUEUE_CONFIG | Listens to Flow Workspace's QueueTopic.Tx to process messages waiting to be sent |
| REGION | Queue region; must match the workspace transactor. Locally it is cockroach |

With compose.mock.yaml, the Graph API points to the local whatsapp-mock container, which receives Flow Workspace's replies and pushes statuses.

## Switching to a real account

This round covers local development only. Steps 1 to 4 are done; once a real account is available, a separate step 5 acceptance is needed.

1. Prepare a Meta app, a WhatsApp Business account and a business number, and get the Phone Number ID, WABA ID and a server-side access token.
2. Configure reachable HTTPS domains for Flow Workspace and the WhatsApp service, and update WHATSAPP_PUBLIC_URL and WHATSAPP_ALLOWED_ORIGINS.
3. Change WHATSAPP_GRAPH_URL to Meta's official Graph address and set WHATSAPP_GRAPH_VERSION to a version supported at that time. The code does not pin a real version number.
4. Configure WHATSAPP_APP_SECRET and WHATSAPP_VERIFY_TOKEN securely on the server. Keep SECRET the same as in the existing Flow Workspace deployment.
5. Reconnect on the integration page with the real IDs and token. In Meta's tools, enter the webhook address shown in the UI and the same verify token, and configure the message subscription.
6. Create templates in Meta's WhatsApp Manager and wait for approval. This version can only send templates with body variables; do not put variables in the template header or buttons, and do not use an image header.
7. Verify sending, receiving, statuses and templates with a Meta test number first. Before going live, separately review permissions, templates, customer consent, current pricing, backups and monitoring.

## WAHA deployment checklist

- Use WAHA 2026.6.1 or later from the official devlikeapro/waha image. The free image supports multiple sessions. This integration targets WEBJS.
- Set WHATSAPP_PROVIDER=waha (the default), WHATSAPP_WAHA_URL to the internal WAHA URL, WHATSAPP_WAHA_API_KEY to the server-side API key and WHATSAPP_WAHA_WEBHOOK_SECRET to the webhook HMAC secret. Configure these through your deployment secret store.
- Set WHATSAPP_WAHA_WEBHOOK_URL to a private URL reachable from WAHA, such as http://whatsapp:8098/webhook/waha. Without an override, the service appends /webhook/waha to WHATSAPP_PUBLIC_URL.
- Keep WAHA and its dashboard off the public internet. Restrict network access and require the API key and a dashboard password.
- Keep the WhatsApp service volume mounted at /var/lib/whatsapp. It stores the durable inbox and private media. Run a single WhatsApp service writer for the integration registry.
- For the official Meta API, set WHATSAPP_PROVIDER=meta and retain the current Meta credentials and webhooks.

## Local WAHA simulator

Use the dev stack with the overlay services/whatsapp/mock/compose.waha.mock.yaml alongside the base compose files. Put randomly generated, local-only values for WHATSAPP_WAHA_API_KEY and WHATSAPP_WAHA_WEBHOOK_SECRET in the untracked dev/.env.whatsapp.local file. The simulator listens on loopback port 18099 (8099 is taken by hulypulse in the dev stack). All simulator API and control requests take the local key in the X-Api-Key header.

Get a test session name from the local WAHA API or derive it from the test workspace ID and the verified test social ID using sessionName. The QR is a fixture. Pair through POST /control/{session}/scan with an unused simulated number in the 155501xxxxx range. POST /control/{session}/event accepts { event, payload } and forwards a signed event. POST /control/{session}/status accepts { status } to test disconnection. Use the Meta overlay compose.mock.yaml to test the legacy adapter separately.

## Workspace service settings and supervision

- Deploy the account backend and transactor before the updated WhatsApp, recognizer, mail and front images. The account service stores workspace WAHA, AI and mail settings as reserved account-secret rows. Set the recognizer's SERVER_SECRET to the same signing secret as the account service, and continue setting MAIL_WORKSPACE on the mailbox service to select its workspace.
- In Settings → Integrations → Service settings, a workspace Owner writes the WAHA URL and credentials, business card AI settings, and SMTP/IMAP settings. Saved secrets are masked and the API only returns their mask. Environment variables remain fallback values. Clearing a workspace override restores its environment fallback.
- Limit allowed destinations in the WhatsApp service environment using WHATSAPP_WAHA_ALLOWED_ORIGINS, PROSPECTS_AI_ALLOWED_ORIGINS, MAIL_ALLOWED_SMTP_HOSTS and MAIL_ALLOWED_IMAP_HOSTS. Values are comma-separated. Provision these before entering service URLs or hosts for the first time.
- Use a private multi-session WAHA instance (2026.6.1 or later). With WEBJS and video, use the devlikeapro/waha:chrome image on a supported architecture. The workspace administrator key is for server-side session and key administration. Application messages, media downloads and history use scoped per-session keys.
- Set history import to 0 to disable the initial import, or choose up to 90 days. Catch-up runs at startup and on the recurring scan, with a three-day fallback horizon if no import horizon is configured. Initial import and catch-up use bounded pages. Historical attachments download on demand.
- Supervision is opt-in for every account, including Owners. Allowlist only designated workspace members. The connection dialog informs employees, and opening a specific employee conversation is audited. The supervision screen never sends messages in the employee's name.
