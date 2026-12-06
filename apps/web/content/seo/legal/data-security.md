---
status: published
title: Data Security at PDFMonkey | Storage, Retention and Deletion
description: Where PDFMonkey stores your PDFs, how they are encrypted, exactly when they are deleted, and how to remove your data or account.
h1: Data Security
updated: "December 6, 2026"
---

This page explains what happens to your documents and account data: where they are kept, how they are protected, and when they are deleted. For our technical safeguards, see [Security](/security).

## What we store
- **Your PDFs:** the original file you upload and each version created when you edit it, so Undo and Redo work.
- **Account details:** your email address, name, and hashed password (guest sessions have no email or password).
- **Document details:** file name, page count, size, and edit history, used to show your dashboard and versions.

## How files are protected
Files are encrypted with AES-256-GCM before they are written to disk, and are only decrypted in memory when you open, edit, or download them. All traffic uses HTTPS.

## When files are deleted
- **Guest sessions:** files are deleted automatically 24 hours after upload. An automatic cleanup job runs every hour.
- **Signed-in accounts:** files stay until you delete them from your dashboard. Deleting a document removes every stored version.
- **Organization workspaces:** files are deleted after the retention period set by your organization (90 days by default).

## Where data is processed
Documents are stored and processed on our own servers. Text recognition (OCR) runs on those servers too. Account and document details are kept in a managed MongoDB Atlas database. Website traffic passes through Cloudflare, which protects the site and speeds it up.

## Analytics
We use Microsoft Clarity to record how people use PDFMonkey (clicks, scrolling, and session replays) so we can improve the site and the editor. This includes the editor and your workspace: recordings can capture text you type into the editor, file names, and other content shown on screen. Clarity does not capture the rendered PDF pages themselves, and it always hides password fields. Recordings are stored by Microsoft and handled under the [Microsoft Privacy Statement](https://privacy.microsoft.com/privacystatement). Do not use PDFMonkey for documents you would not want included in these recordings.

## Your control
- Delete any document at any time from your dashboard.
- When you export a PDF, you can choose to strip metadata (such as author and creation software) from the copy you download.
- To delete your account or get a copy of your data, email [navnitrai5389@gmail.com](mailto:navnitrai5389@gmail.com) from the address you signed up with.

## Questions
Email [navnitrai5389@gmail.com](mailto:navnitrai5389@gmail.com) or visit our [Contact](/contact) page.
