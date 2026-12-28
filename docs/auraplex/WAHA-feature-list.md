# WAHA full feature list (company WAHA, version 2026.10.1, 196 endpoints)

Read on 2026-11-30 from the endpoint page of the company WAHA instance (address kept in local notes, not in the public repository). Read only; no endpoints were called.
Legend: ✅ already have · 👍 recommended · ⚪ maybe later · ❌ not recommended

| Group | Count | What it covers | Us |
|---|---|---|---|
| Pairing | 7 | QR scan, pairing with a code, passkey pairing, session screenshot | ✅ QR scan; 👍 add "pair with a code" (enter an 8-character code when scanning is inconvenient) |
| Api Keys | 6 | Create / update / delete keys, media-download-only keys, control-only keys | ✅ Every number already has its own key (used inside the server, never shown on pages) |
| Sessions | 15 | Create / start / stop / restart / log out / delete sessions, session info | ✅ Bind, unbind, status |
| Profile | 5 | View own profile, change name, change about text, change / remove picture | ❌ Change it on the phone |
| Chatting | 26 | Text, image, file, voice, video, sticker, link preview, buttons, lists, forward, seen, typing, reactions, star, polls, location, contact card, reply, number status check | ✅ Text / image / file / voice; 👍 video, forward, seen, typing, reactions, reply, location, contact card, star; ⚪ polls; ❌ buttons / lists (often not shown in new WhatsApp versions) |
| Chats | 16 | Chat list, overview, delete chat, chat picture, messages, clear, mark read, get message by id, delete message, edit message, pin / unpin message, archive / unarchive, mark unread | ✅ List, messages; 👍 chat picture, mark read / unread, revoke (delete), edit, pin message, archive; ❌ clear a whole chat, delete a whole chat |
| Calls | 1 | Reject incoming calls | ✅ (call record + reject). **There is no endpoint for outgoing calls** |
| Channels | 14 | Create / delete / follow / search channels | ❌ Not needed |
| Status | 6 | Post text / image / voice / video status, delete | ❌ Broadcast-like; risks the number being banned |
| Labels | 7 | Create / update / delete labels, label chats, find chats by label | ✅ Labels stored in our system; 👍 sync to the phone for Business numbers (Business numbers only) |
| Contacts | 13 | All contacts, profile, **check whether a number has WhatsApp**, about text, picture, block / unblock, create or update contact, internal ID mapping | 👍 Number check, picture, about text, save to phone contacts; ❌ block |
| Groups | 39 | Create group, group list, group info, join by invite code, leave, delete, group picture, name, description, who can send messages / edit info, join approval, invite code, member list, add, remove, promote / demote admins, member tags | ✅ View groups, send group messages; 👍 create group, add / remove members, change name / description, invite link, promote admins; ⚪ join approval, send permissions |
| Presence | 4 | Set own presence, see the other party online / typing | 👍 Show the customer as "online / typing" |
| Events | 1 | Send event invitations (WhatsApp calendar events) | ⚪ Could be used to book meetings with customers |
| Observability | 10 | Server health, version, logs and more | ❌ For the person who runs the server |
| Media | 2 | Convert voice / video to WhatsApp formats | ✅ Used internally when sending voice and video |
| Apps | 7 + 17 | Manage apps such as Chatwoot, number formats for Argentina / Brazil / Mexico and others, MCP | ❌ Our site is already the customer service system |

Note: different engines (WEBJS / NOWEB / GOWS) support different features. Before building anything, confirm which engine the company WAHA uses and whether each feature works on it.

---

# Appendix: full list of the 196 endpoints (company WAHA 2026.10.1, copied on 2026-11-30)

`{session}` = the employee's WhatsApp session name; `{chatId}` = the other party's number@c.us or the group ID@g.us. When building WhatsApp features, check here first, then confirm engine support in the official WAHA documentation.

## Pairing
GET /api/{session}/auth/qr · POST /api/{session}/auth/request-code · GET /api/{session}/auth/passkey/challenge · POST /api/{session}/auth/passkey · GET /api/{session}/auth/passkey/confirmation · POST /api/{session}/auth/passkey/confirm · GET /api/screenshot

## Api Keys
POST /api/keys · GET /api/keys · POST /api/keys/media · POST /api/keys/control · PUT /api/keys/{id} · DELETE /api/keys/{id}

## Sessions
GET /api/sessions · POST /api/sessions · GET/PUT/DELETE /api/sessions/{session} · GET /api/sessions/{session}/me · GET /api/sessions/{session}/capping (new conversation send quota) · GET /api/sessions/{session}/timelock (new conversation lock status) · POST /api/sessions/{session}/start · stop · logout · restart · POST /api/sessions/start · /api/sessions/stop · /api/sessions/logout

## Profile
GET /api/{session}/profile · PUT /api/{session}/profile/name · PUT /api/{session}/profile/status · PUT/DELETE /api/{session}/profile/picture

## Chatting
POST /api/sendText (also GET) · sendImage · sendFile · sendVoice · sendVideo · sendSticker · send/link-custom-preview · sendButtons · sendList · forwardMessage · sendSeen · startTyping · stopTyping · PUT /api/reaction · PUT /api/star · POST sendPoll · sendPollVote · sendLocation · sendContactVcard · send/buttons/reply · GET /api/messages · GET /api/checkNumberStatus · POST /api/reply (deprecated; use reply_to when sending) · sendLinkPreview (deprecated) · GET /api/{session}/new-message-id

## Chats
GET /api/{session}/chats · GET/POST /api/{session}/chats/overview · DELETE /api/{session}/chats/{chatId} · GET …/chats/{chatId}/picture · GET/DELETE …/chats/{chatId}/messages · POST …/messages/read · GET/DELETE/PUT …/messages/{messageId} · POST …/messages/{messageId}/pin · unpin · POST …/chats/{chatId}/archive · unarchive · unread

## Calls
POST /api/{session}/calls/reject (reject only, **no outgoing calls**)

## Channels
GET/POST /api/{session}/channels · DELETE/GET …/channels/{id} · GET …/{id}/messages/preview · POST …/{id}/follow · unfollow · mute · unmute · POST …/channels/search/by-view · by-text · GET …/search/views · countries · categories

## Status
POST /api/{session}/status/text · image · voice · video · delete · GET …/status/new-message-id

## Labels (Business numbers)
GET/POST /api/{session}/labels · PUT/DELETE …/labels/{labelId} · GET/PUT …/labels/chats/{chatId} · GET …/labels/{labelId}/chats

## Contacts
GET /api/contacts/all · GET /api/contacts · GET /api/contacts/check-exists · GET /api/contacts/about · GET /api/contacts/profile-picture · POST /api/contacts/block · unblock · GET /api/{session}/contacts/{id} · PUT /api/{session}/contacts/{chatId} · GET /api/{session}/lids · lids/count · lids/{lid} · lids/pn/{phoneNumber}

## Groups
POST/GET /api/{session}/groups · GET …/groups/join-info · POST …/groups/join · GET …/groups/count · POST …/groups/refresh · GET/DELETE …/groups/{id} · POST …/{id}/leave · GET/PUT/DELETE …/{id}/picture · PUT …/{id}/description · PUT …/{id}/subject · GET/PUT …/{id}/settings/security/info-admin-only · messages-admin-only · member-add-mode · member-share-history-mode · membership-approval · GET …/{id}/participants/join-requests · POST …/join-requests/approve · reject · GET …/{id}/invite-code · POST …/invite-code/revoke · GET …/{id}/participants · GET …/participants/v2 · GET …/participants/v2/tags · GET/PUT …/participants/v2/tags/my · GET …/participants/v2/tags/{participantId} · POST …/{id}/participants/add · remove · POST …/{id}/admin/promote · demote

## Presence
POST/GET /api/{session}/presence · GET …/presence/{chatId} · POST …/presence/{chatId}/subscribe

## Events
POST /api/{session}/events

## Observability
GET /ping · /health · /api/server/version · /api/server/environment · /api/server/status · POST /api/server/stop · GET /api/server/debug/cpu · heapsnapshot · browser/trace/{session} · GET /api/version

## Media
POST /api/{session}/media/convert/voice · convert/video

## Apps
GET/POST /api/apps · GET/PUT/DELETE /api/apps/{id} · POST /api/apps/{id}/purge · POST /api/apps/{app}/{session}/purge · POST /mcp · Number format apps (Argentina / Brazil / Mexico / generic), 4 endpoints each: GET …/{session}/cache/memory · cache/db · cache/stats · DELETE cache/purge
