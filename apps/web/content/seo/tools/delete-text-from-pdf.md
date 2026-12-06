---
slug: delete-text-from-pdf
status: published
priority: 18
volume: 500
competition: Med
silo: Edit
primaryKeyword: delete text from pdf
supportingKeywords:
  - how to remove text from pdf
  - erase text in pdf
  - remove text from pdf online free
  - how to remove words in pdf
  - delete text in pdf document
title: Delete Text from PDF So It Is Really Gone | NativePDF
description: Delete text from PDF pages so search and copy cannot find it. Draw a box, remove the words with a white fill, then check the export. Free, no account.
h1: Delete Text from PDF
heroSubtitle: Remove words, lines, or whole blocks from a PDF. The characters under your box are deleted from the file, and a white fill leaves clean blank space.
editorMode: native
editorSubTool: redact
redactFill: white
ctaLabel: Upload PDF to Delete Text
imageAlt: Redact tool set to white fill used to delete text from pdf on a contract page
competitorNotes: "Several free tools (PDFescape, basic Smallpdf tools) 'erase' by drawing a white rectangle, which leaves the words searchable and copyable underneath. Forum threads recommend the Ctrl+F and copy-paste tests. NativePDF's redact tool removes the text and image pixels inside the box; this page sets White fill and shows how to verify the result."
related:
  - slug: add-text-to-pdf
    anchor: add text to pdf free
  - slug: pdf-to-editable-pdf-online
    anchor: pdf to editable pdf online
  - slug: white-out-pdf
    anchor: white out pdf online free
  - slug: redact-pdf-online
    anchor: redact pdf online free
  - slug: fix-typo-in-pdf
    anchor: fix typo in pdf online
---

If you want to delete text from PDF pages, the question that matters is whether the words are gone or only hidden. Plenty of tools paint a white rectangle over the words. The page looks clean, but the text is still in the file, and anyone can find it with search or copy it out. NativePDF removes the characters themselves. You draw a box, the text and any image pixels inside it are deleted, and the area is filled with white so the page looks like the words were never there.

## How to Delete Text from PDF Pages

1. Upload the PDF. Files up to 15 MB, no account needed. The editor opens with the redact tool selected and the fill already set to White.
2. Drag a box around the words. Cover the whole word or line with a little margin. Anything that falls inside the box is removed, so keep the edges clear of words you want to keep.
3. Click **Permanently Redact Region**. The text under the box is deleted and the space turns white. Leave the label field empty for a blank result.
4. Repeat for each spot, on each page. Every removal is its own version, so Undo steps back one at a time.
5. Export. Download the PDF. Turning on metadata stripping also clears the document title and author fields.

## What You End Up With

The words are removed, but nothing moves into their place. Lines below do not shift up, and a sentence with a word cut from the middle keeps a gap. That is fine for deleting a line, a footer, a stamp, or a stray note. If you want the remaining sentence to close up or read differently, use one of these instead:

- Rewrite the line. In Native Content mode, click the line (it shows a blue box) and retype it without the unwanted words.
- Fill the gap. Use the Paragraph tool to type replacement text into the white space.
- Withhold, visibly. For legal or official documents, a black fill shows readers that something was removed on purpose.

## Check That the Words Are Really Gone

Open the downloaded file in any PDF reader and run two tests:

1. Search. Press Ctrl+F (Cmd+F on a Mac) and type one of the removed words. It should not be found. If the same word appears elsewhere on the page, search for an unusual phrase from the deleted part instead.
2. Copy. Drag to select across the blank area and paste into a plain text editor. Nothing from the deleted text should appear.

If something survives, it was usually outside the box. Go back to the editor, draw a slightly larger box, and export again.

## Things That Can Go Wrong

### Nearby words disappeared too
The box clipped part of the next line. Undo, then draw a tighter box. Zooming in before you drag makes this easier.

### The page is a scan
On a scan, words are part of a picture. The redact tool still works, because it deletes the image pixels inside the box. Search will not find the words afterward, but it could not find them before either. If you want to change words in a scan rather than blank them, use Scanned OCR mode.

### The white area shows on a colored background
White fill is plain white. On a shaded table cell or a colored header it will show as a white patch. Black fill, or rewriting the line in Native Content mode, may look better there.

### I need the original back
Restore it from Version History. Your first upload is always kept there until the file expires.

## Frequently Asked Questions

### Can I delete one word in the middle of a sentence?
Yes, but the gap will stay. For a sentence that reads naturally afterward, click the line in Native Content mode and retype it without that word.

### Does this remove hidden text too, like OCR layers?
Yes. Any text inside the box is removed, including the invisible text layer that OCR adds to scanned pages.

### Can I delete text from many pages at once?
Not automatically. You draw a box on each page. To remove whole pages, use Pages mode instead.

### Is the deleted text recoverable from the downloaded file?
No. The characters are not in the exported PDF. They exist only in earlier versions in your editor history, which are deleted with the file.
