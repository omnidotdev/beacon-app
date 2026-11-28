---
"@omnidotdev/beacon-app": minor
---

Deleting a conversation, or clearing all chats, now also deletes its history on Beacon's servers (the messages and anything Beacon remembered from it); if that can't be done, the conversation stays so you can try again. The chat connection no longer puts your access token in its address: it sends it in its first message. PDFs attached to messages are read one at a time
