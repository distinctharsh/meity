
import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { formidable } from 'formidable';

export const config = {
  api: {
    bodyParser: false,
  },
};

const execFileAsync = promisify(execFile);

// =====================================================
// CONFIGURATION
// =====================================================

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const MAX_QDF_SIZE = 50 * 1024 * 1024;
const MAX_TEXT_BUFFER = 20 * 1024 * 1024;

const QPDF_PATH = process.env.QPDF_PATH || 'qpdf';
const PDFTOTEXT_PATH = process.env.PDFTOTEXT_PATH || 'pdftotext';

// =====================================================
// PDF SECURITY INSPECTION
// =====================================================

async function inspectPDF(filePath) {
  const qdfPath = path.join(
    os.tmpdir(),
    `inspect-${crypto.randomUUID()}.qdf`
  );

  try {
    // -------------------------------------------------
    // 1. Validate PDF structure using qpdf
    // -------------------------------------------------

    await execFileAsync(
      QPDF_PATH,
      ['--check', filePath],
      {
        timeout: 15000,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      }
    );

    // -------------------------------------------------
    // 2. Decode PDF streams into QDF
    // -------------------------------------------------

    await execFileAsync(
      QPDF_PATH,
      [
        '--qdf',
        '--object-streams=disable',
        '--decode-level=specialized',
        filePath,
        qdfPath,
      ],
      {
        timeout: 30000,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      }
    );

    // -------------------------------------------------
    // 3. Check decoded QDF size
    // -------------------------------------------------

    const qdfStats = await fs.stat(qdfPath);

    if (qdfStats.size > MAX_QDF_SIZE) {
      throw new Error('Decoded PDF content exceeds allowed size');
    }

    const qdfBuffer = await fs.readFile(qdfPath);
    const decodedContent = qdfBuffer.toString('latin1');

    // -------------------------------------------------
    // 4. Extract readable PDF text
    // -------------------------------------------------

    const { stdout: extractedText } = await execFileAsync(
      PDFTOTEXT_PATH,
      [
        '-enc',
        'UTF-8',
        '-nopgbrk',
        filePath,
        '-',
      ],
      {
        timeout: 30000,
        maxBuffer: MAX_TEXT_BUFFER,
        encoding: 'utf8',
        windowsHide: true,
      }
    );

    // Scan both decoded PDF objects and extracted text.
    const searchableContent =
      `${decodedContent}\n${extractedText}`;

    // -------------------------------------------------
    // 5. HTML TAG DETECTION
    // -------------------------------------------------

    const htmlPatterns = [
      /<\s*html\b/i,
      /<\s*head\b/i,
      /<\s*body\b/i,
      /<\s*script\b/i,
      /<\s*iframe\b/i,
      /<\s*object\b/i,
      /<\s*embed\b/i,
      /<\s*svg\b/i,
      /<\s*form\b/i,
      /<\s*applet\b/i,
      /<\s*link\b/i,
      /<\s*meta\b/i,
      /<\s*img\b/i,
      /<\s*style\b/i,
    ];

    // -------------------------------------------------
    // 6. PHP / SERVER-SIDE SCRIPT DETECTION
    // -------------------------------------------------

    const phpPatterns = [
      /<\?php\b/i,
      /<\?=/i,
      /<\?(?:\s|=)/i,
      /\?>/i,
      /<%[\s\S]{0,500}?%>/i,
    ];

    // -------------------------------------------------
    // 7. JAVASCRIPT AND EVENT HANDLER DETECTION
    // -------------------------------------------------

    const javascriptPatterns = [
      /javascript\s*:/i,
      /\beval\s*\(/i,
      /\balert\s*\(/i,
      /\bconfirm\s*\(/i,
      /\bprompt\s*\(/i,
      /\bdocument\s*\.\s*cookie\b/i,
      /\bwindow\s*\.\s*location\b/i,
      /\bdocument\s*\.\s*write\s*\(/i,
      /\bsettimeout\s*\(/i,
      /\bsetinterval\s*\(/i,
      /\bon[a-z]+\s*=/i,
      /\bfetch\s*\(/i,
      /\bxmlhttprequest\b/i,
    ];

    // -------------------------------------------------
    // 8. ACTIVE PDF FEATURES
    // -------------------------------------------------

    const activePdfPatterns = [
      /\/JavaScript\b/i,
      /\/JS\b/i,
      /\/Launch\b/i,
      /\/EmbeddedFile\b/i,
      /\/EmbeddedFiles\b/i,
      /\/RichMedia\b/i,
      /\/OpenAction\b/i,
      /\/AA\b/i,
      /\/SubmitForm\b/i,
      /\/ImportData\b/i,
      /\/XFA\b/i,
      /\/Filespec\b/i,
    ];

    // -------------------------------------------------
    // 9. CHECK ALL PATTERNS
    // -------------------------------------------------

    const allPatterns = [
      ...htmlPatterns,
      ...phpPatterns,
      ...javascriptPatterns,
      ...activePdfPatterns,
    ];

    for (const pattern of allPatterns) {
      if (pattern.test(searchableContent)) {
        throw new Error(
          `Prohibited PDF content detected: ${pattern}`
        );
      }
    }

    return true;

  } finally {
    // Always remove temporary QDF file.
    await fs.unlink(qdfPath).catch(() => {});
  }
}

// =====================================================
// MAIN UPLOAD API
// =====================================================

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');

    return res.status(405).json({
      message: 'Method not allowed',
    });
  }

  let uploadedTempPath = null;

  try {
    // -------------------------------------------------
    // 1. VALIDATE CONTENT TYPE
    // -------------------------------------------------

    const contentType = req.headers['content-type'] || '';

    if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
      return res.status(400).json({
        message: 'Invalid content type',
      });
    }

    // -------------------------------------------------
    // 2. PARSE MULTIPART REQUEST USING FORMIDABLE
    // -------------------------------------------------

    const form = formidable({
      multiples: false,
      maxFiles: 1,
      maxFileSize: MAX_FILE_SIZE,
      maxTotalFileSize: MAX_FILE_SIZE,
      allowEmptyFiles: false,
      minFileSize: 1,
      uploadDir: os.tmpdir(),
      keepExtensions: true,
      filename: (_name, _ext, part) => {
        // Temporary server-generated filename.
        return `upload-${crypto.randomUUID()}.tmp`;
      },
    });

    const [fields, files] = await form.parse(req);

    // Only accept the field named "file".
    const fileEntry = files.file;
    const uploadedFile = Array.isArray(fileEntry)
      ? fileEntry[0]
      : fileEntry;

    if (!uploadedFile) {
      return res.status(400).json({
        message: 'No file uploaded in the file field',
      });
    }

    uploadedTempPath = uploadedFile.filepath;

    // -------------------------------------------------
    // 3. BASIC FILE VALIDATION
    // -------------------------------------------------

    if (!uploadedFile.size || uploadedFile.size <= 0) {
      return res.status(400).json({
        message: 'Uploaded file is empty',
      });
    }

    if (uploadedFile.size > MAX_FILE_SIZE) {
      return res.status(413).json({
        message: 'File exceeds the maximum allowed size of 10 MB',
      });
    }

    const originalName = uploadedFile.originalFilename || '';
    const mimeType = (uploadedFile.mimetype || '').toLowerCase();

    // -------------------------------------------------
    // 4. CHECK FILE EXTENSION
    // -------------------------------------------------

    const originalExtension = path.extname(originalName).toLowerCase();

    if (originalExtension !== '.pdf') {
      return res.status(400).json({
        message: 'Only PDF files are allowed',
      });
    }

    // -------------------------------------------------
    // 5. CHECK MIME TYPE
    // -------------------------------------------------

    if (mimeType && mimeType !== 'application/pdf') {
      return res.status(400).json({
        message: 'Invalid MIME type. Only application/pdf is allowed.',
      });
    }

    // -------------------------------------------------
    // 6. CHECK ACTUAL PDF SIGNATURE
    // -------------------------------------------------

    const fileHandle = await fs.open(uploadedTempPath, 'r');

    let signature;

    try {
      signature = Buffer.alloc(5);
      await fileHandle.read(signature, 0, 5, 0);
    } finally {
      await fileHandle.close();
    }

    if (signature.toString('ascii') !== '%PDF-') {
      return res.status(400).json({
        message: 'Invalid PDF file. File signature does not match PDF format.',
      });
    }

    // -------------------------------------------------
    // 7. PDF SECURITY INSPECTION
    // -------------------------------------------------

    try {
      await inspectPDF(uploadedTempPath);
    } catch (pdfError) {
      console.error(
        'PDF security rejection:',
        pdfError.message
      );

      return res.status(400).json({
        message:
          'PDF rejected. Invalid PDF structure or prohibited HTML, PHP, JavaScript or active PDF content detected.',
      });
    }

    // -------------------------------------------------
    // 8. CREATE UPLOAD DIRECTORY
    // -------------------------------------------------

    const uploadsDir = path.join(
      process.cwd(),
      'public',
      'uploads',
      'important-links'
    );

    await fs.mkdir(uploadsDir, {
      recursive: true,
      mode: 0o750,
    });

    // -------------------------------------------------
    // 9. GENERATE SERVER-SIDE FILENAME
    // -------------------------------------------------

    const uniqueFileName =
      `${crypto.randomUUID()}.pdf`;

    const destinationPath = path.join(
      uploadsDir,
      uniqueFileName
    );

    const relativePath =
      `/uploads/important-links/${uniqueFileName}`;

    // -------------------------------------------------
    // 10. SAVE FILE AFTER ALL VALIDATIONS
    // -------------------------------------------------

    await fs.copyFile(
      uploadedTempPath,
      destinationPath,
      fs.constants.COPYFILE_EXCL
    );

    // Set restrictive file permissions.
    await fs.chmod(destinationPath, 0o640);

    // -------------------------------------------------
    // 11. SUCCESS RESPONSE
    // -------------------------------------------------

    return res.status(200).json({
      message: 'File uploaded successfully',
      filePath: relativePath,
      fileName: uniqueFileName,
      originalName: path.basename(originalName),
      fileSize: uploadedFile.size,
    });

  } catch (error) {
    console.error('Upload error details:', error);

    if (
      error.code === 'LIMIT_FILE_SIZE' ||
      error.httpCode === 413
    ) {
      return res.status(413).json({
        message: 'File exceeds the maximum allowed size of 10 MB',
      });
    }

    return res.status(500).json({
      message: 'Failed to upload file',
    });

  } finally {
    // Remove Formidable temporary upload file.
    if (uploadedTempPath) {
      await fs.unlink(uploadedTempPath).catch(() => {});
    }
  }
}
