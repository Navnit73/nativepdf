---
status: published
title: Security at PDFMonkey | How We Protect Your Files
description: How PDFMonkey secures your account and documents - HTTPS, encrypted file storage, hashed passwords, secure sessions, isolated processing, and how to report a vulnerability.
h1: Security
updated: "December 6, 2026"
---

PDF files often contain contracts, IDs, and financial records. This page explains the safeguards built into PDFMonkey. For how your data is stored and deleted, see [Data Security](/data-security).

## Encryption in transit
Every connection to PDFMonkey uses HTTPS (TLS). Plain HTTP requests are redirected to HTTPS, so documents and passwords are never sent unencrypted between your browser and our servers.

## Encryption at rest
Every uploaded file, and every version created when you edit it, is encrypted with AES-256-GCM before it is written to disk. GCM also detects tampering: a file that has been altered fails to decrypt instead of being served.

## Accounts and sessions
- Passwords are hashed with scrypt and a unique random salt. We never store or see your password.
- Sign-in cookies are HttpOnly (page scripts cannot read them), Secure (sent over HTTPS only), and SameSite=Lax. Sessions expire after 14 days.
- Sign-in and guest-session creation are rate limited to slow down password guessing and abuse.

## Isolated document processing
PDF editing, OCR, and form detection run in a separate processing service that is not reachable from the internet. It only accepts requests from our web application, which authenticates every call with a shared secret. OCR runs on our own servers; your documents are not sent to third-party AI services.

## Access control for teams
- Organization workspaces use roles (owner, admin, editor, viewer), checked on every request.
- API keys are stored only as hashes, shown once when created, scoped to specific permissions, and can be revoked at any time.
- Admin actions such as adding members or creating API keys are recorded in an audit log.

## Reporting a vulnerability
If you find a security issue, email [navnitrai5389@gmail.com](mailto:navnitrai5389@gmail.com) with steps to reproduce. Please do not access other people's data, and give us reasonable time to fix the issue before disclosing it. We appreciate responsible reports.
