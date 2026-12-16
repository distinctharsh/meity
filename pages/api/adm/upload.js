
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { IncomingForm } from 'formidable';

const execFileAsync = promisify(execFile);

export const config = {
  api: {
    bodyParser: false,
  },
};

// =====================================================
// CONFIGURATION
// =====================================================

const MAX_FILE_SIZE = 50 * 1024 * 1024;

// Windows XAMPP: configure these paths in environment
// variables or use the default executable paths below.
//
// Windows examples:
// C:\Program Files\qpdf\bin\qpdf.exe
// C:\poppler\Library\bin\pdftotext.exe
//
// Ubuntu examples:
// /usr/bin/qpdf
// /usr/bin/pdftotext

const QPDF_PATH =
  process.env.QPDF_PATH ||
  'qpdf';

const PDFTOTEXT_PATH =
  process.env.PDFTOTEXT_PATH ||
  'pdftotext';

// =====================================================
// DETECT FILE TYPE USING MAGIC BYTES
// =====================================================

async function detectFileType(filePath) {
  const fd = await fs.promises.open(filePath, 'r');

  try {
    const buffer = Buffer.alloc(16);

    const { bytesRead } = await fd.read(
      buffer,
      0,
      buffer.length,
      0
    );

    const data = buffer.subarray(0, bytesRead);

    // PDF
    if (
      data.length >= 5 &&
      data.subarray(0, 5).toString() === '%PDF-'
    ) {
      return 'pdf';
    }

    // JPEG
    if (
      data.length >= 3 &&
      data[0] === 0xff &&
      data[1] === 0xd8 &&
      data[2] === 0xff
    ) {
      return 'jpeg';
    }

    // PNG
    if (
      data.length >= 8 &&
      data.subarray(0, 8).equals(
        Buffer.from([
          0x89, 0x50, 0x4e, 0x47,
          0x0d, 0x0a, 0x1a, 0x0a,
        ])
      )
    ) {
      return 'png';
    }

    // WEBP
    if (
      data.length >= 12 &&
      data.subarray(0, 4).toString() === 'RIFF' &&
      data.subarray(8, 12).toString() === 'WEBP'
    ) {
      return 'webp';
    }

    return null;

  } finally {
    await fd.close();
  }
}

// =====================================================
// PDF SECURITY INSPECTION
// =====================================================

async function inspectPDF(filePath) {

  const qdfPath = path.join(
    os.tmpdir(),
    `pdf-check-${crypto.randomUUID()}.qdf`
  );

  try {

    // -------------------------------------------------
    // 1. CHECK PDF STRUCTURE USING QPDF
    // -------------------------------------------------

    await execFileAsync(
      QPDF_PATH,
      [
        '--check',
        filePath,
      ],
      {
        timeout: 30000,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      }
    );

    // -------------------------------------------------
    // 2. DECODE PDF STREAMS USING QPDF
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
        timeout: 60000,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      }
    );

    // -------------------------------------------------
    // 3. READ DECODED PDF CONTENT
    // -------------------------------------------------

    const pdfContent = await fs.promises.readFile(
      qdfPath
    );

    const decodedContent =
      pdfContent.toString('latin1');

    // -------------------------------------------------
    // 4. EXTRACT READABLE PDF TEXT USING PDFTOTEXT
    // -------------------------------------------------

    const { stdout: extractedText } =
      await execFileAsync(
        PDFTOTEXT_PATH,
        [
          '-enc',
          'UTF-8',
          '-nopgbrk',
          filePath,
          '-',
        ],
        {
          timeout: 60000,
          maxBuffer: 20 * 1024 * 1024,
          windowsHide: true,
        }
      );

    // -------------------------------------------------
    // 5. COMBINE CONTENT FOR SCANNING
    // -------------------------------------------------

    const searchableContent =
      `${decodedContent}\n${extractedText}`;

    // -------------------------------------------------
    // 6. HTML TAG DETECTION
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
      /<\s*img\b/i,

      /<\s*applet\b/i,
      /<\s*link\b/i,
      /<\s*meta\b/i,

      /<\s*style\b/i,
      /<\s*video\b/i,
      /<\s*audio\b/i,

    ];

    // -------------------------------------------------
    // 7. PHP AND SERVER-SIDE SCRIPT DETECTION
    // -------------------------------------------------

    const serverScriptPatterns = [

      /<\?php\b/i,
      /<\?=/i,
      // /<\?[\s=]/i,
      // /\?>/i,

      // /<%[\s\S]{0,500}?%>/i,

    ];

    // -------------------------------------------------
    // 8. JAVASCRIPT DETECTION
    // -------------------------------------------------

    const javascriptPatterns = [

      /javascript\s*:/i,

      /\beval\s*\(/i,

      /\bdocument\s*\.\s*cookie\b/i,

      /\bwindow\s*\.\s*location\b/i,

      /\bdocument\s*\.\s*write\s*\(/i,

      /\bsettimeout\s*\(/i,

      /\bsetinterval\s*\(/i,

      /\bonload\s*=/i,

      /\bonerror\s*=/i,

      /\bonclick\s*=/i,

      /\bonmouseover\s*=/i,

      /\bfetch\s*\(/i,

      /\bxmlhttprequest\b/i,

      /\balert\s*\(/i,

    ];

    // -------------------------------------------------
    // 9. ACTIVE PDF FEATURES
    // -------------------------------------------------

    const activePDFPatterns = [

        // /\/javascript\b/i,

        // /\/js\b/i,

        // /\/launch\b/i,

        // /\/embeddedfile\b/i,

        // /\/embeddedfiles\b/i,

        // /\/richmedia\b/i,

        // /\/openaction\b/i,

        // /\/aa\b/i,

        // /\/submitform\b/i,

        // /\/importdata\b/i,

        // /\/xfa\b/i,

        // /\/filespec\b/i,

        // Additional MEDIA patterns
        /\/S\s*\/JavaScript\b/i,
        /\/S\s*\/Launch\b/i,
        /\/S\s*\/SubmitForm\b/i,
        /\/S\s*\/ImportData\b/i,

      ];

    // -------------------------------------------------
    // 10. SCAN ALL PATTERNS
    // -------------------------------------------------

    const javascriptActionPattern =
      /\/S\s*\/JavaScript\b[\s\S]{0,2000}?\/JS\s*(?:\(|<|\d+\s+\d+\s+R)/i;


    // -------------------------------------------------
    // 11. ADDITIONAL SUSPICIOUS TEXT PATTERNS
    // -------------------------------------------------

    const suspiciousTextPatterns = [

      // Actual script element with content
      /<\s*script\b[^>]*>[\s\S]{0,2000}?<\s*\/\s*script\s*>/i,

      // PHP opening tag
      /<\?php\b/i,

      // PHP short echo
      /<\?=/i,

      // HTML executable event handler
      /<\s*[a-z][a-z0-9-]*\b[^>]*\bon[a-z]+\s*=/i,

      // JavaScript URL in HTML attributes
      /<\s*[a-z][a-z0-9-]*\b[^>]*\b(?:href|src|action)\s*=\s*["']?\s*javascript\s*:/i,

    ];


    const allPatterns = [
      ...htmlPatterns,
      ...serverScriptPatterns,
      ...javascriptPatterns,
      ...activePDFPatterns,
      ...suspiciousTextPatterns,
    ];

    for (const pattern of allPatterns) {

      if (pattern.test(searchableContent)) {

        console.error(
          'PDF security pattern detected:',
          pattern.toString()
        );

        throw new Error(
          `Prohibited PDF content detected: ${pattern}`
        );
      }
    }

    if (javascriptActionPattern.test(decodedContent)) {

      throw new Error(
        'JavaScript action found inside PDF.'
      );

    }

    return true;

  } finally {

    // Always remove temporary QDF file.
    await fs.promises
      .unlink(qdfPath)
      .catch(() => {});

  }
}

// =====================================================
// MAIN UPLOAD API
// =====================================================

export default async function handler(req, res) {

  // ---------------------------------------------------
  // 1. ONLY POST REQUESTS
  // ---------------------------------------------------

  if (req.method !== 'POST') {
    return res.status(405).json({
      error: 'Method not allowed',
    });
  }

  const form = new IncomingForm({

    multiples: false,

    keepExtensions: true,

    maxFileSize: MAX_FILE_SIZE,

    maxTotalFileSize: MAX_FILE_SIZE,

    maxFiles: 1,

    allowEmptyFiles: false,

  });

  let tempPath = null;

  try {

    // -------------------------------------------------
    // 2. PARSE MULTIPART FORM
    // -------------------------------------------------

    const { fields, files } = await new Promise(
      (resolve, reject) => {

        form.parse(req, (err, fields, files) => {

          if (err) {
            reject(err);
          } else {
            resolve({
              fields,
              files,
            });
          }

        });

      }
    );

    // -------------------------------------------------
    // 3. GET UPLOADED FILE
    // -------------------------------------------------

    const file =
      files.file ||
      files.upload ||
      files.image ||
      null;

    if (!file) {
      return res.status(400).json({
        error: 'No file uploaded',
      });
    }

    const f = Array.isArray(file)
      ? file[0]
      : file;

    tempPath = f.filepath || f.path;

    if (
      !tempPath ||
      !fs.existsSync(tempPath)
    ) {
      return res.status(400).json({
        error: 'Uploaded file could not be found',
      });
    }

    // -------------------------------------------------
    // 4. VALIDATE FILE SIZE
    // -------------------------------------------------

    const actualSize = f.size || 0;

    if (
      actualSize <= 0 ||
      actualSize > MAX_FILE_SIZE
    ) {

      await fs.promises
        .unlink(tempPath)
        .catch(() => {});

      tempPath = null;

      return res.status(400).json({
        error:
          'Invalid file size. Maximum allowed size is 50 MB.',
      });
    }

    // -------------------------------------------------
    // 5. ORIGINAL FILENAME
    // -------------------------------------------------

    const origName =
      f.originalFilename ||
      f.name ||
      'upload';

    const ext = path
      .extname(origName)
      .toLowerCase();

    // -------------------------------------------------
    // 6. ALLOWED EXTENSIONS
    // -------------------------------------------------

    const allowedExtensions = [
      '.pdf',
      '.jpg',
      '.jpeg',
      '.png',
      '.webp',
    ];

    if (!allowedExtensions.includes(ext)) {

      await fs.promises
        .unlink(tempPath)
        .catch(() => {});

      tempPath = null;

      return res.status(400).json({
        error:
          'Only PDF, JPG, JPEG, PNG and WEBP files are allowed.',
      });
    }

    // -------------------------------------------------
    // 7. ALLOWED MIME TYPES
    // -------------------------------------------------

    const allowedMimeTypes = [
      'application/pdf',
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
    ];

    const mimeType = f.mimetype
      ? f.mimetype.toLowerCase()
      : '';

    if (!allowedMimeTypes.includes(mimeType)) {

      await fs.promises
        .unlink(tempPath)
        .catch(() => {});

      tempPath = null;

      return res.status(400).json({
        error: 'Invalid MIME type.',
      });
    }

    // -------------------------------------------------
    // 8. DETECT ACTUAL FILE CONTENT
    // -------------------------------------------------

    const detectedType =
      await detectFileType(tempPath);

    if (!detectedType) {

      await fs.promises
        .unlink(tempPath)
        .catch(() => {});

      tempPath = null;

      return res.status(400).json({
        error: 'Invalid file content.',
      });
    }

    // -------------------------------------------------
    // 9. CHECK EXTENSION AGAINST ACTUAL CONTENT
    // -------------------------------------------------

    const extensionMatches =

      (detectedType === 'pdf' && ext === '.pdf') ||

      (
        detectedType === 'jpeg' &&
        (ext === '.jpg' || ext === '.jpeg')
      ) ||

      (detectedType === 'png' && ext === '.png') ||

      (detectedType === 'webp' && ext === '.webp');

    if (!extensionMatches) {

      await fs.promises
        .unlink(tempPath)
        .catch(() => {});

      tempPath = null;

      return res.status(400).json({
        error:
          'File content does not match the file extension.',
      });
    }

    // -------------------------------------------------
    // 10. CHECK MIME TYPE AGAINST ACTUAL CONTENT
    // -------------------------------------------------

    const mimeMatches =

      (
        detectedType === 'pdf' &&
        mimeType === 'application/pdf'
      ) ||

      (
        detectedType === 'jpeg' &&
        (
          mimeType === 'image/jpeg' ||
          mimeType === 'image/jpg'
        )
      ) ||

      (
        detectedType === 'png' &&
        mimeType === 'image/png'
      ) ||

      (
        detectedType === 'webp' &&
        mimeType === 'image/webp'
      );

    if (!mimeMatches) {

      await fs.promises
        .unlink(tempPath)
        .catch(() => {});

      tempPath = null;

      return res.status(400).json({
        error:
          'File content does not match the MIME type.',
      });
    }

    // -------------------------------------------------
    // 11. PDF SECURITY INSPECTION
    // -------------------------------------------------

    if (detectedType === 'pdf') {

      try {

        await inspectPDF(tempPath);

      } catch (pdfError) {

        console.error(
          'PDF security rejection:',
          pdfError.message
        );

        await fs.promises
          .unlink(tempPath)
          .catch(() => {});

        tempPath = null;

        return res.status(400).json({
          error:
            'PDF rejected. Invalid PDF structure or prohibited HTML, PHP, JavaScript or active PDF content detected.',
        });

      }

    }

    // -------------------------------------------------
    // 12. TYPE DIRECTORY
    // -------------------------------------------------

    const type = Array.isArray(fields.type)
      ? fields.type[0]
      : fields.type || 'general';

    const safeType = String(type)
      .replace(/[^a-zA-Z0-9_-]/g, '');

    if (!safeType) {

      await fs.promises
        .unlink(tempPath)
        .catch(() => {});

      tempPath = null;

      return res.status(400).json({
        error: 'Invalid upload type.',
      });
    }

    // -------------------------------------------------
    // 13. CREATE UPLOAD DIRECTORY
    // -------------------------------------------------

    const uploadDir = path.join(
      process.cwd(),
      'public',
      'uploads',
      safeType
    );

    await fs.promises.mkdir(uploadDir, {
      recursive: true,
    });

    // -------------------------------------------------
    // 14. GENERATE SERVER-SIDE FILENAME
    // -------------------------------------------------

    const fileName =
      `${crypto.randomUUID()}${ext}`;

    const destPath = path.join(
      uploadDir,
      fileName
    );

    // -------------------------------------------------
    // 15. SAVE ONLY AFTER ALL VALIDATIONS
    // -------------------------------------------------

    await fs.promises.copyFile(
      tempPath,
      destPath,
      fs.constants.COPYFILE_EXCL
    );

    // Delete temporary upload.
    await fs.promises
      .unlink(tempPath)
      .catch(() => {});

    tempPath = null;

    // -------------------------------------------------
    // 16. RESPONSE
    // -------------------------------------------------

    const publicUrl =
      `/uploads/${safeType}/${fileName}`;

    const fileSizeKB =
      (actualSize / 1024).toFixed(1);

    const fileSizeDisplay =
      fileSizeKB < 1024
        ? `${fileSizeKB} KB`
        : `${(fileSizeKB / 1024).toFixed(1)} MB`;

    return res.status(200).json({

      filePath: publicUrl,

      fileSize: fileSizeDisplay,

      location: publicUrl,

      url: publicUrl,

    });

  } catch (err) {

    console.error(
      'Upload error:',
      err
    );

    // -------------------------------------------------
    // 17. CLEANUP TEMPORARY FILE
    // -------------------------------------------------

    if (tempPath) {

      await fs.promises
        .unlink(tempPath)
        .catch(() => {});

    }

    if (
      err &&
      (
        err.code === 'LIMIT_FILE_SIZE' ||
        err.httpCode === 413
      )
    ) {

      return res.status(413).json({
        error:
          'File exceeds the maximum allowed size of 50 MB.',
      });

    }

    return res.status(500).json({
      error: 'Upload failed',
    });

  }
}
