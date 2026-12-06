---
slug: convert-pdf-image-to-text
status: published
priority: 11
volume: 500
competition: Low
silo: OCR
primaryKeyword: convert pdf image to text
supportingKeywords:
  - pdf image text recognition
  - convert pdf picture to text
  - convert pdf of images to text
  - convert photo pdf to text pdf
  - change image pdf to text
title: Convert PDF Image to Text You Can Copy | NativePDF
description: Convert PDF image to text you can copy. OCR reads the scanned page, then you paste the words into email, Word or Google Docs. No .txt or .docx export.
h1: Convert PDF Image to Text
heroSubtitle: Read the words out of a scanned or photographed PDF, then paste them into whatever app you are writing in.
editorMode: ocr
ctaLabel: Upload Image PDF
imageAlt: OCR text list beside a scanned page, used to convert pdf image to text
competitorNotes: "OCR2Edit, Smallpdf and iLovePDF offer image-to-text or PDF-to-Word with OCR, often behind paid tiers. NativePDF does not export .txt or .docx. It runs RapidOCR on image pages and gives two copy routes: copy a recognised line from the Replacement Text box, or embed a searchable layer, export, and copy from any PDF reader. Layout (columns, tables) is not preserved; printed text only."
related:
  - slug: pdf-ocr-online-free
    anchor: online free pdf ocr
  - slug: scanned-pdf-to-editable-pdf
    anchor: scanned pdf to editable pdf online
  - slug: change-pdf-file-name
    anchor: change name of pdf file
  - slug: rotate-pdf-pages
    anchor: rotate pdf pages online free
---

Someone sent you a PDF that is really a set of pictures: a phone scan of a letter, screenshots saved as PDF, a faxed contract. You want to quote a paragraph or reuse a list, but the text will not select. To **convert PDF image to text** with NativePDF, you run OCR on the file and then copy the recognised words into the app you are working in.

To be clear up front: there is no download as a .txt or Word file. The result is text you copy and paste. For a paragraph, a list or a few pages, that is usually all you need.

## First, check whether you need OCR at all

Open the PDF in any reader and try to select a sentence.

- **The words highlight one by one:** the file already has real text. Just copy it; no OCR needed.
- **Nothing selects, or the whole page highlights as one block:** the page is an image. Carry on below.

Mixed files are common. A contract might be typed except for a scanned signature page. OCR only processes the image pages and leaves real text alone.

## How to Convert PDF Image to Text and Copy It

### Step 1: Upload the file
Drop the PDF above (up to 15 MB). It opens in Scanned OCR mode.

### Step 2: Click Run RapidOCR Analysis
The whole document is read. Each detected line gets an amber box on the page and an entry in the side panel with a confidence score.

### Step 3: Copy the text, using one of two routes

**Route A: a line or two.** Click a line on the page or in the list. The **Replacement Text** box fills with the recognised words. Select them there and press Ctrl+C (Cmd+C on a Mac). Copying changes nothing; the page is only edited if you click **Inpaint Background & Replace Text**, so leave that button alone.

**Route B: whole pages.** Click **Make Searchable Only (No Text Edits)** with the searchable layer option ticked, then **Export PDF**. Open the download in any PDF reader, drag across the text you want (or use Select All on that page), and copy. This is quicker when you need more than a handful of lines.

## Pasting into other apps

Text copied from a scan arrives as plain lines. How it lands depends on where you paste:

| Pasting into | How to paste cleanly | What to expect |
|---|---|---|
| Word | Paste Options > Keep Text Only | One paragraph per printed line until you join them |
| Google Docs | Ctrl+Shift+V (paste without formatting) | Same line breaks as the scan |
| Email or notes app | Normal paste | Fine for short passages |
| Google Sheets or Excel | Normal paste | Each line in its own row; table columns are not kept |

To remove the extra line breaks in Word, use Find and Replace: search for ^p and replace with a space, then put back the real paragraph breaks.

## Check the text before you use it

OCR makes predictable mistakes, and a quick proofread catches most of them:

- **Look-alike characters:** 0 and O, 1 and l and I, "rn" and "m".
- **Numbers:** decimal points, commas and currency symbols are easy to drop. Check every amount against the scan.
- **Hyphenated words** at line ends come through split, as "inform-" and "ation".
- **Columns:** two-column pages can come through in an order that mixes the columns. Copy one column at a time with Route B.

The confidence score next to each line is a useful hint. Lines with a low score are the ones to read carefully.

## Limits worth knowing

- **Printed text only.** Handwriting recognises poorly.
- **Image quality matters.** Blurry phone shots and small, low-resolution screenshots give more errors. A page that came out sideways should be rotated upright before OCR.
- **No layout.** Fonts, bold, tables and columns are not carried over, only the words.
- **No export formats.** There is no .txt, .docx or spreadsheet download.

## Frequently Asked Questions

### Can I download the text as a Word or .txt file?
No. Copy the text and paste it into Word, Google Docs or a text editor, then save it from there.

### Why do pasted lines break in the middle of sentences?
Each printed line on the scan becomes its own line of text. Join them with a find-and-replace in your word processor.

### Does it work on screenshots saved as a PDF?
Yes, if the text in the screenshot is large and sharp enough to read comfortably when you zoom in. Tiny text in a small screenshot recognises badly.

### Does running OCR change my PDF?
Running the analysis does not. Making the file searchable or editing a line creates a new version, and the original stays in Version History.
