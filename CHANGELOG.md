# @omnidotdev/beacon-app

## 0.5.0

### Minor Changes

- [#92](https://github.com/omnidotdev/beacon-app/pull/92) [`eea141d`](https://github.com/omnidotdev/beacon-app/commit/eea141dccc208f1c463bc29a55b03764e4eed26b) Thanks [@coopbri](https://github.com/coopbri)! - You can now switch persona from the top of the chat, and picking a persona from the menu on a phone closes the menu.

- [#75](https://github.com/omnidotdev/beacon-app/pull/75) [`52f9c1b`](https://github.com/omnidotdev/beacon-app/commit/52f9c1bf779ff7b34d17e92ced670cac5a22494e) Thanks [@coopbri](https://github.com/coopbri)! - Attached images that don't pass Omni's content check now say so plainly, with a next step and a support contact. When the check can't run, a separate message asks you to try again.

- [#96](https://github.com/omnidotdev/beacon-app/pull/96) [`80f7bd2`](https://github.com/omnidotdev/beacon-app/commit/80f7bd2ab1d4e2330e8bda5f5e61bfd4f16aef8f) Thanks [@coopbri](https://github.com/coopbri)! - Copy any answer, or a single block of code in it, with one tap.

- [#90](https://github.com/omnidotdev/beacon-app/pull/90) [`a3b4f8e`](https://github.com/omnidotdev/beacon-app/commit/a3b4f8e07d4f244ed4527f368a802a06a835ce95) Thanks [@coopbri](https://github.com/coopbri)! - The app now finds Beacon gateways on your local network on its own, so Setup lists them without typing an address.

- [#96](https://github.com/omnidotdev/beacon-app/pull/96) [`80f7bd2`](https://github.com/omnidotdev/beacon-app/commit/80f7bd2ab1d4e2330e8bda5f5e61bfd4f16aef8f) Thanks [@coopbri](https://github.com/coopbri)! - Replies now appear as they are written. You can stop a reply partway and keep what it said, or press Try again under the last answer for a new one.

- [#93](https://github.com/omnidotdev/beacon-app/pull/93) [`48799fb`](https://github.com/omnidotdev/beacon-app/commit/48799fbb4891008f498d9fa8be313ea5613af685) Thanks [@coopbri](https://github.com/coopbri)! - You can now attach images, PDFs and text files in the desktop and mobile apps, not only on the web.

- [#89](https://github.com/omnidotdev/beacon-app/pull/89) [`0a49e07`](https://github.com/omnidotdev/beacon-app/commit/0a49e07708332484d5d4d7455ec7691b41817c19) Thanks [@coopbri](https://github.com/coopbri)! - The Android app now opens on Setup, where you connect or pair your own Beacon gateway on your network, instead of a blank screen. Plain http is used only for gateways at local addresses; any other gateway needs an https address.

- [#93](https://github.com/omnidotdev/beacon-app/pull/93) [`48799fb`](https://github.com/omnidotdev/beacon-app/commit/48799fbb4891008f498d9fa8be313ea5613af685) Thanks [@coopbri](https://github.com/coopbri)! - Leaving the app, switching chats or losing signal no longer loses a reply. Beacon keeps writing it, and it is there when you come back.

- [#98](https://github.com/omnidotdev/beacon-app/pull/98) [`50d3ff7`](https://github.com/omnidotdev/beacon-app/commit/50d3ff79e95acbf8e7781e9e5bf1508ba966d5fa) Thanks [@coopbri](https://github.com/coopbri)! - Your chats now show on every device you sign in on, so you can open, continue, or delete them anywhere. Images and files attached to a chat stay on the device you sent them from.

- [#97](https://github.com/omnidotdev/beacon-app/pull/97) [`eaf9f19`](https://github.com/omnidotdev/beacon-app/commit/eaf9f19309f199f78834863745fb90061cffff82) Thanks [@coopbri](https://github.com/coopbri)! - The phone app can now connect to your own gateway by scanning a QR code: run `beacon connect` on the gateway's computer and tap Scan QR code in setup. There is no address or key to type.

### Patch Changes

- [#86](https://github.com/omnidotdev/beacon-app/pull/86) [`93e65c3`](https://github.com/omnidotdev/beacon-app/commit/93e65c35770bc807a5e81652d5c9b60393f5a43c) Thanks [@coopbri](https://github.com/coopbri)! - The Android app builds again: it now uses built-in TLS instead of the system's OpenSSL, which Android does not have.

- [#97](https://github.com/omnidotdev/beacon-app/pull/97) [`eaf9f19`](https://github.com/omnidotdev/beacon-app/commit/eaf9f19309f199f78834863745fb90061cffff82) Thanks [@coopbri](https://github.com/coopbri)! - The Android app now remembers your gateway's API key after it closes, kept encrypted on the phone, and stores its device identity the same way.

- [#87](https://github.com/omnidotdev/beacon-app/pull/87) [`a8ca197`](https://github.com/omnidotdev/beacon-app/commit/a8ca197851e6ac6a345b3716150d325a5986be03) Thanks [@coopbri](https://github.com/coopbri)! - The Android app no longer closes on launch, and it shows the Beacon logo as its app icon.

- [#89](https://github.com/omnidotdev/beacon-app/pull/89) [`0a49e07`](https://github.com/omnidotdev/beacon-app/commit/0a49e07708332484d5d4d7455ec7691b41817c19) Thanks [@coopbri](https://github.com/coopbri)! - On Android, the header and chat box no longer sit under the status bar, navigation bar or keyboard.

- [#94](https://github.com/omnidotdev/beacon-app/pull/94) [`dbc95d4`](https://github.com/omnidotdev/beacon-app/commit/dbc95d444a86aa885fa17169aa230373a0526ff9) Thanks [@coopbri](https://github.com/coopbri)! - The home page now lists Signal instead of Slack, which Beacon no longer connects to.

- [#92](https://github.com/omnidotdev/beacon-app/pull/92) [`eea141d`](https://github.com/omnidotdev/beacon-app/commit/eea141dccc208f1c463bc29a55b03764e4eed26b) Thanks [@coopbri](https://github.com/coopbri)! - Chat no longer says to connect an AI provider when the gateway was briefly unreachable, and it notices a newly added model without a restart.

- [#74](https://github.com/omnidotdev/beacon-app/pull/74) [`63caaac`](https://github.com/omnidotdev/beacon-app/commit/63caaac0c6ad5bc43eea543d95a3f087b664d899) Thanks [@coopbri](https://github.com/coopbri)! - Self-hosted installs no longer trust a client-sent `cf-connecting-ip` header for sign-in rate limits and session IPs. Set `TRUSTED_PROXY_HEADERS=cf-connecting-ip` when the app runs behind Cloudflare.

- [#95](https://github.com/omnidotdev/beacon-app/pull/95) [`a941c2f`](https://github.com/omnidotdev/beacon-app/commit/a941c2fc92c697f5a01c489dd2b6f3e74c5a54d6) Thanks [@coopbri](https://github.com/coopbri)! - On a new chat, the border between the two overlapping avatars is now even all the way round.

- [#72](https://github.com/omnidotdev/beacon-app/pull/72) [`444163b`](https://github.com/omnidotdev/beacon-app/commit/444163b1ab028916fdd1a8d07074b63089e33634) Thanks [@coopbri](https://github.com/coopbri)! - The Free plan description now matches the plan catalog.

- [#83](https://github.com/omnidotdev/beacon-app/pull/83) [`c0f9500`](https://github.com/omnidotdev/beacon-app/commit/c0f950029b3f95216dffe75c4471f40fdb8f0d35) Thanks [@coopbri](https://github.com/coopbri)! - The app can now connect to a self-hosted gateway that has an API key: enter the key with the gateway's address in setup, and the app keeps it in the device's keychain, or for the current tab on the web. If the gateway later refuses the key, the app forgets it and asks for it again in setup.

- [#92](https://github.com/omnidotdev/beacon-app/pull/92) [`eea141d`](https://github.com/omnidotdev/beacon-app/commit/eea141dccc208f1c463bc29a55b03764e4eed26b) Thanks [@coopbri](https://github.com/coopbri)! - Chat reconnects to your gateway when the app returns to the foreground or comes back online, and says the gateway can't be reached instead of asking you to sign in again.

- [#82](https://github.com/omnidotdev/beacon-app/pull/82) [`6892d6b`](https://github.com/omnidotdev/beacon-app/commit/6892d6b2810ff627fcfb4fe69833d28410a25f02) Thanks [@coopbri](https://github.com/coopbri)! - The desktop and iOS apps now keep their device identity in the operating system's keychain instead of browser storage, and move an existing identity there on first launch so the device keeps its ID.

- [#79](https://github.com/omnidotdev/beacon-app/pull/79) [`dbcb703`](https://github.com/omnidotdev/beacon-app/commit/dbcb703bb599de762aeb926bc85cb54b1f2d7a8c) Thanks [@coopbri](https://github.com/coopbri)! - When a gateway is already holding as many devices as it allows, the app stops retrying until you connect again, instead of reconnecting over and over.

- [#91](https://github.com/omnidotdev/beacon-app/pull/91) [`3bb6405`](https://github.com/omnidotdev/beacon-app/commit/3bb64051e554df5cd2fd9c83dedfcff21e86b1e3) Thanks [@coopbri](https://github.com/coopbri)! - The Beacon logo and persona avatars are now solid, so nothing behind them shows through.

- [#92](https://github.com/omnidotdev/beacon-app/pull/92) [`eea141d`](https://github.com/omnidotdev/beacon-app/commit/eea141dccc208f1c463bc29a55b03764e4eed26b) Thanks [@coopbri](https://github.com/coopbri)! - Your avatar on the empty chat screen is now solid, so the persona's avatar no longer shows through it.

- [#95](https://github.com/omnidotdev/beacon-app/pull/95) [`a941c2f`](https://github.com/omnidotdev/beacon-app/commit/a941c2fc92c697f5a01c489dd2b6f3e74c5a54d6) Thanks [@coopbri](https://github.com/coopbri)! - A reply no longer shows up several times when the app finds its gateway again while the reply is being written.

- [#95](https://github.com/omnidotdev/beacon-app/pull/95) [`a941c2f`](https://github.com/omnidotdev/beacon-app/commit/a941c2fc92c697f5a01c489dd2b6f3e74c5a54d6) Thanks [@coopbri](https://github.com/coopbri)! - Avatars beside chat messages stay round on narrow screens.

- [#78](https://github.com/omnidotdev/beacon-app/pull/78) [`cc0e792`](https://github.com/omnidotdev/beacon-app/commit/cc0e7928a7cacd7362c3a1b3b9e8cadd695a3bff) Thanks [@coopbri](https://github.com/coopbri)! - A scheduled run's result that arrives while Beacon is replying now shows as its own message instead of inside the reply, and it is saved to the chat Beacon kept it in.

- [#77](https://github.com/omnidotdev/beacon-app/pull/77) [`1d071ec`](https://github.com/omnidotdev/beacon-app/commit/1d071ecdb2c475a8029c7f9c4cd574b14343d363) Thanks [@coopbri](https://github.com/coopbri)! - A scheduled run's result now shows as its own message, in the chat you last opened or in a new chat named after it, instead of being added to the start of your next reply. A reply cut off by a lost connection no longer carries into the next one.

- [#92](https://github.com/omnidotdev/beacon-app/pull/92) [`eea141d`](https://github.com/omnidotdev/beacon-app/commit/eea141dccc208f1c463bc29a55b03764e4eed26b) Thanks [@coopbri](https://github.com/coopbri)! - The message box hint for a missing AI model is shorter, so it fits on one line on phones.

- [#85](https://github.com/omnidotdev/beacon-app/pull/85) [`438ec94`](https://github.com/omnidotdev/beacon-app/commit/438ec942afffdc877085135a4d4f12fda30ebb16) Thanks [@coopbri](https://github.com/coopbri)! - The AI providers settings no longer say that signing in with Omni gives cross-device sync, which is not available yet.

## 0.4.1

### Patch Changes

- [#62](https://github.com/omnidotdev/beacon-app/pull/62) [`4c6c88f`](https://github.com/omnidotdev/beacon-app/commit/4c6c88f96406241ed8668f95b7f3856c3d41fb6a) Thanks [@coopbri](https://github.com/coopbri)! - Signing in to Beacon works again. After the last update, signing in could bring you back to the same page still signed out; Beacon now picks up your sign-in as before.

- [#64](https://github.com/omnidotdev/beacon-app/pull/64) [`a504df1`](https://github.com/omnidotdev/beacon-app/commit/a504df12f51683a62e39aabf96ed4bb3ddb9cb0e) Thanks [@coopbri](https://github.com/coopbri)! - The chat keeps its place when you resize the window. At the newest message, it stays there; reading earlier messages, the message you were on stays put, and a reply arriving no longer pulls you down. Sending a message or opening another conversation still jumps to the newest message

- [#60](https://github.com/omnidotdev/beacon-app/pull/60) [`509321f`](https://github.com/omnidotdev/beacon-app/commit/509321f5545c23ba774d49905cbbc03729b0a279) Thanks [@coopbri](https://github.com/coopbri)! - Restore a sign-in that ended in Omni (signed out and in again elsewhere) in place instead of signing you out. One tab signs in again and the others follow, so signing in again in several tabs no longer fails. If that does not work, the page offers a "Sign in again" button.

- [#68](https://github.com/omnidotdev/beacon-app/pull/68) [`13cf58b`](https://github.com/omnidotdev/beacon-app/commit/13cf58b4b8e24d993f0c49272f6a9e55c6ef1725) Thanks [@coopbri](https://github.com/coopbri)! - The app now serves its own robots.txt and sitemap.xml, so search engines find its public pages at their current address. The structured data in each page's head is now escaped safely.

- [#65](https://github.com/omnidotdev/beacon-app/pull/65) [`60fd8f2`](https://github.com/omnidotdev/beacon-app/commit/60fd8f21304e3b1320232d5e043dc2dcb569a754) Thanks [@coopbri](https://github.com/coopbri)! - Opening a Beacon link while signed out (a chat, memories, or settings page, say) now goes straight to sign-in and returns to that page afterwards, instead of landing on the chat home.

- [#70](https://github.com/omnidotdev/beacon-app/pull/70) [`4996842`](https://github.com/omnidotdev/beacon-app/commit/4996842fd91c8a6ad1ff14a440e03ba55898e8c5) Thanks [@coopbri](https://github.com/coopbri)! - Stay signed in when you sign in to another Omni app.

- [#69](https://github.com/omnidotdev/beacon-app/pull/69) [`649de76`](https://github.com/omnidotdev/beacon-app/commit/649de768d8c4907a6a11335af5a9a139776e7c54) Thanks [@coopbri](https://github.com/coopbri)! - Fixes pages that load data on the server failing to render after the TanStack Start security update.

- [#67](https://github.com/omnidotdev/beacon-app/pull/67) [`2ce944c`](https://github.com/omnidotdev/beacon-app/commit/2ce944cfac357e2bc869c1940ebc049a48f61477) Thanks [@coopbri](https://github.com/coopbri)! - Updates TanStack Start to fix a cross-site scripting issue.

## 0.4.0

### Minor Changes

- [#58](https://github.com/omnidotdev/beacon-app/pull/58) [`fb106f1`](https://github.com/omnidotdev/beacon-app/commit/fb106f1537111bd2235db7b57f143cb67fb4107a) Thanks [@coopbri](https://github.com/coopbri)! - The chat has a new look. Each tool the assistant uses shows as a card with the assistant's name, the tool, and what it was given (a search, a file, a web address), with a spinner while it runs and "Failed" if it doesn't work. Your messages sit in a soft orange bubble, replies read as plain text on the page, and lists, quotes, and code in replies are spaced more tightly. In light mode, links and code in replies, and notices such as running out of AI credits, are now easy to read

## 0.3.0

### Minor Changes

- [#44](https://github.com/omnidotdev/beacon-app/pull/44) [`6763983`](https://github.com/omnidotdev/beacon-app/commit/67639835b8f6a465823918f7275b3869cdb99103) Thanks [@coopbri](https://github.com/coopbri)! - Attach images, PDFs, and plain text, Markdown, or CSV files to a chat message (up to 3): pick them with the attach button, paste a screenshot, or drop files on the composer. Images go to the assistant as images and files as their text. Each image is screened and has its embedded details (location, camera, capture time) removed before it is sent. Attachments are kept with the conversation on this device, shown in its history, and deleted with it; deleting a conversation now asks for confirmation first

- [#45](https://github.com/omnidotdev/beacon-app/pull/45) [`e1ee937`](https://github.com/omnidotdev/beacon-app/commit/e1ee9372816485a0817f02fab5fcc3902b2b60dc) Thanks [@coopbri](https://github.com/coopbri)! - Deleting a conversation, or clearing all chats, now also deletes its history on Beacon's servers (the messages and anything Beacon remembered from it); if that can't be done, the conversation stays so you can try again. The chat connection no longer puts your access token in its address: it sends it in its first message. PDFs attached to messages are read one at a time

- [#53](https://github.com/omnidotdev/beacon-app/pull/53) [`9ff410c`](https://github.com/omnidotdev/beacon-app/commit/9ff410c436753ffb8949e44cd4c8f232e41e0fde) Thanks [@coopbri](https://github.com/coopbri)! - The model picker moves out of the chat composer into Settings, as a "Default model" choice under Chat that every conversation uses (the recommended model is picked for you until you choose another). When no AI provider is connected, the chat now says to connect one and links to Settings, and the dashboard shows a plain "Ready to chat" status instead of a model id

- [#43](https://github.com/omnidotdev/beacon-app/pull/43) [`86436c1`](https://github.com/omnidotdev/beacon-app/commit/86436c1e6a56588fdc24245a695af683718833b6) Thanks [@coopbri](https://github.com/coopbri)! - Links from Beacon to your Omni account (Manage account, Upgrade, Manage subscription, Buy credits, Add a card) now open it as the same account you use in Beacon, even when another account is signed in on the browser

### Patch Changes

- [#51](https://github.com/omnidotdev/beacon-app/pull/51) [`ed48c4b`](https://github.com/omnidotdev/beacon-app/commit/ed48c4b6ff339bce99cdb8258fc03f3ec2909436) Thanks [@coopbri](https://github.com/coopbri)! - A reply that is streaming when your sign-in renews in the background is no longer cut off, and the renewal no longer calls the server over and over in the minute before it happens

- [#48](https://github.com/omnidotdev/beacon-app/pull/48) [`cac40f7`](https://github.com/omnidotdev/beacon-app/commit/cac40f74bd6a2b13871f257001621ad8243fefc6) Thanks [@coopbri](https://github.com/coopbri)! - A tab left open across an update now moves onto the latest version: coming back to an idle tab reloads it, and while something would be lost (typed text, a running request, or an open dialog) a "Beacon has been updated" notice offers a Reload button. A page that hits a file removed by an update reloads once instead of showing an error

- [#57](https://github.com/omnidotdev/beacon-app/pull/57) [`dbc0bd9`](https://github.com/omnidotdev/beacon-app/commit/dbc0bd9f68fbc06887eedd664d5a7641027edf79) Thanks [@coopbri](https://github.com/coopbri)! - The "has been updated" notice no longer appears when nothing you use changed, and Reload always lands on the new version

- [#50](https://github.com/omnidotdev/beacon-app/pull/50) [`98dc059`](https://github.com/omnidotdev/beacon-app/commit/98dc05927e8bbc3868b16105e8d0438d8836add6) Thanks [@coopbri](https://github.com/coopbri)! - The favicon, app icons, and in-app logo now use Beacon's current logo.

- [#47](https://github.com/omnidotdev/beacon-app/pull/47) [`6506e0f`](https://github.com/omnidotdev/beacon-app/commit/6506e0f29fe8aacf1f7b06fcf488a3f0c80101e4) Thanks [@coopbri](https://github.com/coopbri)! - When a reply fails or comes back empty, the chat now says so and offers a Retry that sends the message again, instead of showing nothing

- [#46](https://github.com/omnidotdev/beacon-app/pull/46) [`aad5811`](https://github.com/omnidotdev/beacon-app/commit/aad5811bf2f2ec57a5a039a18417b1a719f9b4a4) Thanks [@coopbri](https://github.com/coopbri)! - Explain the conversation limit: when a new conversation would go past the plan's conversation cap, the chat now says so and links to upgrading, instead of failing with a generic error or retrying the connection

- [#54](https://github.com/omnidotdev/beacon-app/pull/54) [`ef17e47`](https://github.com/omnidotdev/beacon-app/commit/ef17e478af4c78284c2f54ca6204a5a7806ccec7) Thanks [@coopbri](https://github.com/coopbri)! - The conversation list no longer flashes "No conversations yet", and opening a saved conversation no longer flashes the empty new-chat welcome, before your saved chats load; both show a loading state until they have

- [#39](https://github.com/omnidotdev/beacon-app/pull/39) [`11dcbe0`](https://github.com/omnidotdev/beacon-app/commit/11dcbe05e8cefa49ef691173d6263858f94f1480) Thanks [@coopbri](https://github.com/coopbri)! - Beacon now follows your Omni session: switching accounts or signing out in another Omni app switches or signs out here too, the next time you come back to the tab

- [#41](https://github.com/omnidotdev/beacon-app/pull/41) [`4a204d0`](https://github.com/omnidotdev/beacon-app/commit/4a204d06f04b24087368c03d0054b6f51bd1b40a) Thanks [@coopbri](https://github.com/coopbri)! - Beacon no longer jumps around while it loads: text keeps its size while the font loads, your persona shows from the first paint instead of briefly showing Orin, and the example prompts appear with the page instead of pushing it up once connected

- [#55](https://github.com/omnidotdev/beacon-app/pull/55) [`4086b8c`](https://github.com/omnidotdev/beacon-app/commit/4086b8c153d22a1ddd82e5eecb23c51fb9813424) Thanks [@coopbri](https://github.com/coopbri)! - Link previews now pick up a new share image as soon as it changes, instead of showing the old one from cache

- [#49](https://github.com/omnidotdev/beacon-app/pull/49) [`686231c`](https://github.com/omnidotdev/beacon-app/commit/686231c8ea450c0cec24e0ff33cb06d1883ba47b) Thanks [@coopbri](https://github.com/coopbri)! - The model picker for your own Anthropic and OpenAI keys drops the retired Claude Sonnet 4.5 and `o3-mini`; pick Claude Sonnet 5.5 or `gpt-5.6-sol`, their documented replacements, instead.

- [#42](https://github.com/omnidotdev/beacon-app/pull/42) [`ff762bc`](https://github.com/omnidotdev/beacon-app/commit/ff762bcee8e96f4ee0fe48638019f2c7cd1de1b0) Thanks [@coopbri](https://github.com/coopbri)! - Sign-in session tokens stay out of reach of scripts running on the page.

- [#52](https://github.com/omnidotdev/beacon-app/pull/52) [`2044000`](https://github.com/omnidotdev/beacon-app/commit/2044000308907fcfe76f5e580ece8dcd6e61c36f) Thanks [@coopbri](https://github.com/coopbri)! - The sidebar and its conversation list now scroll on their own without dragging the chat behind them, on a phone and on a short desktop window

## 0.2.0

### Minor Changes

- [#23](https://github.com/omnidotdev/beacon-app/pull/23) [`acd89ca`](https://github.com/omnidotdev/beacon-app/commit/acd89cacff75c3332164f2fb5adde1a1769a2e26) Thanks [@coopbri](https://github.com/coopbri)! - When managed AI needs a paid account, chat now says that AI uses Omni credits and offers Buy credits, Upgrade to Pro, or using your own API key, instead of a generic error. Buy credits links open straight on Omni credits on your account.

- [#24](https://github.com/omnidotdev/beacon-app/pull/24) [`caaf058`](https://github.com/omnidotdev/beacon-app/commit/caaf0582d933f41c66c8135f3c934bc7f6d6c269) Thanks [@coopbri](https://github.com/coopbri)! - Offer free monthly AI credits where credits run short. While the card-verified free AI credits offer is live, the out-of-credits and paid-access chat notices, and Settings for a free workspace that is out of credits, show an "Add a card" link for the free monthly AI credits, linking to the AI tab of your account for your personal workspace. Chat now asks you to sign in again when your session cannot name the workspace Beacon bills, and the paid-access notice says "Beacon AI runs on AI credits."

- [#26](https://github.com/omnidotdev/beacon-app/pull/26) [`e2499b0`](https://github.com/omnidotdev/beacon-app/commit/e2499b0b610ac4d4790f2a052dfff08cbbc2afc9) Thanks [@coopbri](https://github.com/coopbri)! - A new chat offers example prompts above the message box, such as "Plan a three-day trip to Lisbon on a budget", picked at random each visit, with More ideas to see others. Picking one drafts it into the message box so you can edit it before sending; nothing is sent until you send it. The examples hide while you type and come back if you clear the box.

- [#16](https://github.com/omnidotdev/beacon-app/pull/16) [`08c4648`](https://github.com/omnidotdev/beacon-app/commit/08c4648c46aee3eba586d491131bda8384a8e897) Thanks [@coopbri](https://github.com/coopbri)! - The model picker now always shows the current Omni models and the right default for your plan. If a model you picked is retired, Beacon switches you to the default. Models from your own Anthropic or OpenAI key are unchanged.

- [#14](https://github.com/omnidotdev/beacon-app/pull/14) [`c4b5f60`](https://github.com/omnidotdev/beacon-app/commit/c4b5f60a8b73429350ee00da5286f851dab52e48) Thanks [@coopbri](https://github.com/coopbri)! - AI usage now draws on your shared Omni credit balance. Settings shows your balance with a Buy Credits action, and chat tells you when you are out of credits or AI is temporarily unavailable.

- [`b79a50a`](https://github.com/omnidotdev/beacon-app/commit/b79a50ab7f80087d119755008a19a2171d764c3f) Thanks [@coopbri](https://github.com/coopbri)! - Redesigned AI provider settings: Omni Credits is now the main way to use AI, with smart routing across Claude, GPT-4o, and Kimi K2.5, and your own keys (Anthropic, OpenAI, OpenRouter) live under Advanced. Fixed the model picker showing nothing for new users.

- [#33](https://github.com/omnidotdev/beacon-app/pull/33) [`fcd8522`](https://github.com/omnidotdev/beacon-app/commit/fcd8522bd1696de7412a028bcd1edc25d61f96fb) Thanks [@coopbri](https://github.com/coopbri)! - Dictate messages in chat: tap the mic, speak, and tap again to add the transcript to your message. Voice dictation is included with Beacon Pro and Team

### Patch Changes

- [#22](https://github.com/omnidotdev/beacon-app/pull/22) [`8681c56`](https://github.com/omnidotdev/beacon-app/commit/8681c562793f23506a6dd2e063182f2f58b625f0) Thanks [@coopbri](https://github.com/coopbri)! - Call the shared balance "AI credits": the out-of-credits notice says "Your personal workspace is out of AI credits." and the managed provider card says its models are billed to your AI credits

- [`a7d65fa`](https://github.com/omnidotdev/beacon-app/commit/a7d65faff8c5dede8f18a75edd53fc6f78e399d9) Thanks [@coopbri](https://github.com/coopbri)! - Beacon now runs on Android 15 and later devices that use 16 KB memory pages.

- [#36](https://github.com/omnidotdev/beacon-app/pull/36) [`4c3ca4f`](https://github.com/omnidotdev/beacon-app/commit/4c3ca4f73dcf07eddbd46c616aa7d28bed2bec39) Thanks [@coopbri](https://github.com/coopbri)! - Signed-out visitors opening a signed-in page (chat, memories, settings) are sent to the landing page again instead of seeing an empty app

- [#20](https://github.com/omnidotdev/beacon-app/pull/20) [`b7a50c4`](https://github.com/omnidotdev/beacon-app/commit/b7a50c43340d3be5f408241b9d5b7f28df469c28) Thanks [@coopbri](https://github.com/coopbri)! - Show the plan and credits of your personal workspace, the workspace Beacon now bills. A plan bought on the Omni account hub for your personal workspace now shows in Settings, and Upgrade, Manage subscription, and Buy credits open the hub for that workspace.

- [#27](https://github.com/omnidotdev/beacon-app/pull/27) [`ffb2029`](https://github.com/omnidotdev/beacon-app/commit/ffb20297fd8a64afa1022afe9b3a5b5a2317ccfe) Thanks [@coopbri](https://github.com/coopbri)! - Hover, focus, and selection states use Beacon's orange brand color or a subtle neutral highlight instead of teal: menus, the command palette, the conversation rename button and field, the settings CLI card, and focused inputs.

- [#15](https://github.com/omnidotdev/beacon-app/pull/15) [`a5b0b66`](https://github.com/omnidotdev/beacon-app/commit/a5b0b66c60335f3c3fcbc2d20eccf9eb9f6fe085) Thanks [@coopbri](https://github.com/coopbri)! - Buying credits now happens on your Omni account, where you can pick a credit pack, instead of a fixed $10 checkout. The out-of-credits notice and subscription settings link straight there.

- [#27](https://github.com/omnidotdev/beacon-app/pull/27) [`ffb2029`](https://github.com/omnidotdev/beacon-app/commit/ffb20297fd8a64afa1022afe9b3a5b5a2317ccfe) Thanks [@coopbri](https://github.com/coopbri)! - Soften the chat's borders: example prompts, the message box, and other shared controls now use the theme's subtle hairline borders and hover states instead of bright white outlines and a teal hover.

- [#13](https://github.com/omnidotdev/beacon-app/pull/13) [`3583b7f`](https://github.com/omnidotdev/beacon-app/commit/3583b7ff885adfe53bd8b9449bfbe2fa6b5fb0ee) Thanks [@coopbri](https://github.com/coopbri)! - Claude Opus 5.5, Sonnet 5.5, and Haiku 5.5 are now available with Omni credits or your own Anthropic key. The retired Claude Sonnet 4 is removed.

- [#30](https://github.com/omnidotdev/beacon-app/pull/30) [`8a0b7aa`](https://github.com/omnidotdev/beacon-app/commit/8a0b7aad548065aeeb39ab49ac608bb793b4ea7d) Thanks [@coopbri](https://github.com/coopbri)! - In Beacon cloud, the Skills and Personas pages show the shared set Omni manages, read-only, instead of install and uninstall controls that every user shared

- [#28](https://github.com/omnidotdev/beacon-app/pull/28) [`3bf4c4c`](https://github.com/omnidotdev/beacon-app/commit/3bf4c4c31c384a6ba27f8a0b2e05d37ec265dca9) Thanks [@coopbri](https://github.com/coopbri)! - Press `?` anywhere, or pick "Keyboard shortcuts" in the command palette, to see every keyboard shortcut. Press `b` to show or hide the sidebar.

- [#29](https://github.com/omnidotdev/beacon-app/pull/29) [`e314ea2`](https://github.com/omnidotdev/beacon-app/commit/e314ea2a6209d5f6d018de62659c399d62b77fdb) Thanks [@coopbri](https://github.com/coopbri)! - Refresh the landing page: show live plan pricing, link the privacy policy and terms, describe voice accurately (hands-free when self-hosted, web voice coming soon), add a card for bringing your own AI key, and tidy the section headings

- [#31](https://github.com/omnidotdev/beacon-app/pull/31) [`3f399cd`](https://github.com/omnidotdev/beacon-app/commit/3f399cd3271c69ef2e32a909129b857bd45380f5) Thanks [@coopbri](https://github.com/coopbri)! - The landing page banner and header stay solid while scrolling, so cards no longer show through them

- [#27](https://github.com/omnidotdev/beacon-app/pull/27) [`ffb2029`](https://github.com/omnidotdev/beacon-app/commit/ffb20297fd8a64afa1022afe9b3a5b5a2317ccfe) Thanks [@coopbri](https://github.com/coopbri)! - Match the empty chat's example prompts to the selected persona: Microcap offers crypto and token questions, Jocko offers discipline and accountability asks, and other personas keep the everyday set.

- [#21](https://github.com/omnidotdev/beacon-app/pull/21) [`fc86bdb`](https://github.com/omnidotdev/beacon-app/commit/fc86bdb9aa4763ff8c2332782d6d26308906d83b) Thanks [@coopbri](https://github.com/coopbri)! - Show the Upgrade action in Settings again. Beacon's plan prices are now read on the server, since the billing service refuses browser requests from Beacon.

- [#18](https://github.com/omnidotdev/beacon-app/pull/18) [`556e81a`](https://github.com/omnidotdev/beacon-app/commit/556e81a977154c9900aea8e2090e2ac2527eb83a) Thanks [@coopbri](https://github.com/coopbri)! - Buy and manage plans on your Omni account. Upgrade in Settings now opens the account hub's confirm step for Beacon Pro, and Manage subscription opens your subscriptions there, where you can change or cancel your plan, update your payment method, and see invoices. The in-app checkout, billing portal, and cancel and renew buttons are removed.

- [#32](https://github.com/omnidotdev/beacon-app/pull/32) [`57f4eb5`](https://github.com/omnidotdev/beacon-app/commit/57f4eb559e82e8dae69e6211fbeca5e3172fa35e) Thanks [@coopbri](https://github.com/coopbri)! - Pricing on the landing page has a monthly and yearly toggle showing the yearly saving, and choosing a paid plan signs you in and continues straight to checkout

- [#25](https://github.com/omnidotdev/beacon-app/pull/25) [`c8d713c`](https://github.com/omnidotdev/beacon-app/commit/c8d713c28dfa5263bf99c591bd38a6d556fb540d) Thanks [@coopbri](https://github.com/coopbri)! - Stop writing users' email addresses to the logs: a failed sign-in token check logs only the error message, not the user's email and name, by moving to `@omnidotdev/providers` v0.2.0.

- [#35](https://github.com/omnidotdev/beacon-app/pull/35) [`5f4b08e`](https://github.com/omnidotdev/beacon-app/commit/5f4b08e7d6f838de29a380d8de69dc5a510c91b5) Thanks [@coopbri](https://github.com/coopbri)! - Fonts are now served from our own site instead of Google Fonts, so loading the app no longer sends your IP address to Google.

- [#27](https://github.com/omnidotdev/beacon-app/pull/27) [`ffb2029`](https://github.com/omnidotdev/beacon-app/commit/ffb20297fd8a64afa1022afe9b3a5b5a2317ccfe) Thanks [@coopbri](https://github.com/coopbri)! - On phones and tablets, Enter in the chat box adds a new line and the send button sends, and the Shift+Enter hint is hidden there. With a keyboard, Enter still sends and Shift+Enter adds a line.
