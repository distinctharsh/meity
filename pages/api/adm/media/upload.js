
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import pool from '@/lib/db';

export const config = {
  api: {
    bodyParser: false,
  },
};

const execFileAsync = promisify(execFile);

// =====================================================
// CONFIGURATION
// =====================================================

const MAX_FILE_SIZE = 30 * 1024 * 1024;
const MAX_FILES = 10;
const MAX_QDF_SIZE = 50 * 1024 * 1024;
const MAX_TEXT_BUFFER = 20 * 1024 * 1024;

const QPDF_PATH = process.env.QPDF_PATH || 'qpdf';
const PDFTOTEXT_PATH = process.env.PDFTOTEXT_PATH || 'pdftotext';

const UPLOAD_DIR = path.join(
  process.cwd(),
  'public',
  'report_document'
);

// =====================================================
// CUSTOM VALIDATION ERROR
// =====================================================

class FileValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FileValidationError';
  }
}

// =====================================================
// ALLOWED FILE EXTENSIONS
// =====================================================

const allowedExtensions = new Set([
  '.pdf',
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.doc',
  '.docx',
  '.txt',
]);

// =====================================================
// MIME TYPE MAP
// =====================================================

const mimeMap = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.doc': 'application/msword',
  '.docx':
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.txt': 'text/plain',
};

// =====================================================
// MULTER CONFIGURATION
// =====================================================

// Memory storage ensures validation happens before
// files are permanently saved.

const storage = multer.memoryStorage();

const upload = multer({
  storage,

  limits: {
    fileSize: MAX_FILE_SIZE,
    files: MAX_FILES,
    fields: 20,
    parts: MAX_FILES + 20,
  },

  fileFilter: function (req, file, cb) {
    const extension = path.extname(
      file.originalname
    ).toLowerCase();

    if (!allowedExtensions.has(extension)) {
      return cb(
        new FileValidationError(
          'Invalid file extension. Allowed: PDF, JPG, JPEG, PNG, GIF, DOC, DOCX and TXT.'
        )
      );
    }

    cb(null, true);
  },
});

// Accept both file and files multipart fields.

const uploadFields = upload.fields([
  { name: 'file', maxCount: MAX_FILES },
  { name: 'files', maxCount: MAX_FILES },
]);

// =====================================================
// FILE SIGNATURE VALIDATION
// =====================================================
// =====================================================
// FILE SIZE CONVERSION
// =====================================================

function formatFileSize(bytes) {
  const MB = 1024 * 1024;

  if (bytes >= MB) {
    return `${(bytes / MB).toFixed(2)} MB`;
  }

  return `${(bytes / 1024).toFixed(2)} KB`;
}
function validateFileSignature(file) {
  const buffer = file.buffer;

  const extension = path.extname(
    file.originalname
  ).toLowerCase();

  if (!buffer || buffer.length === 0) {
    throw new FileValidationError(
      'Empty file is not allowed.'
    );
  }

  switch (extension) {

    // -------------------------------------------------
    // PDF
    // -------------------------------------------------

    case '.pdf': {
      if (
        buffer.length < 5 ||
        buffer.subarray(0, 5).toString('ascii') !== '%PDF-'
      ) {
        throw new FileValidationError(
          'Invalid PDF file signature.'
        );
      }

      break;
    }

    // -------------------------------------------------
    // JPEG
    // -------------------------------------------------

    case '.jpg':
    case '.jpeg': {
      if (
        buffer.length < 3 ||
        buffer[0] !== 0xff ||
        buffer[1] !== 0xd8 ||
        buffer[2] !== 0xff
      ) {
        throw new FileValidationError(
          'Invalid JPEG file signature.'
        );
      }

      break;
    }

    // -------------------------------------------------
    // PNG
    // -------------------------------------------------

    case '.png': {
      const signature = Buffer.from([
        0x89, 0x50, 0x4e, 0x47,
        0x0d, 0x0a, 0x1a, 0x0a,
      ]);

      if (
        buffer.length < 8 ||
        !buffer.subarray(0, 8).equals(signature)
      ) {
        throw new FileValidationError(
          'Invalid PNG file signature.'
        );
      }

      break;
    }

    // -------------------------------------------------
    // GIF
    // -------------------------------------------------

    case '.gif': {
      const signature = buffer
        .subarray(0, 6)
        .toString('ascii');

      if (
        signature !== 'GIF87a' &&
        signature !== 'GIF89a'
      ) {
        throw new FileValidationError(
          'Invalid GIF file signature.'
        );
      }

      break;
    }

    // -------------------------------------------------
    // DOC
    // -------------------------------------------------

    case '.doc': {
      const signature = Buffer.from([
        0xd0, 0xcf, 0x11, 0xe0,
        0xa1, 0xb1, 0x1a, 0xe1,
      ]);

      if (
        buffer.length < 8 ||
        !buffer.subarray(0, 8).equals(signature)
      ) {
        throw new FileValidationError(
          'Invalid DOC file signature.'
        );
      }

      break;
    }

    // -------------------------------------------------
    // DOCX
    // -------------------------------------------------

    case '.docx': {
      const isZip =
        buffer.length >= 4 &&
        buffer[0] === 0x50 &&
        buffer[1] === 0x4b &&
        (
          (buffer[2] === 0x03 && buffer[3] === 0x04) ||
          (buffer[2] === 0x05 && buffer[3] === 0x06) ||
          (buffer[2] === 0x07 && buffer[3] === 0x08)
        );

      if (!isZip) {
        throw new FileValidationError(
          'Invalid DOCX file signature.'
        );
      }

      break;
    }

    // -------------------------------------------------
    // TXT
    // -------------------------------------------------

    case '.txt': {
      if (buffer.includes(0x00)) {
        throw new FileValidationError(
          'Binary content is not allowed in TXT files.'
        );
      }

      try {
        new TextDecoder('utf-8', {
          fatal: true,
        }).decode(buffer);
      } catch {
        throw new FileValidationError(
          'TXT file must contain valid UTF-8 text.'
        );
      }

      break;
    }

    default:
      throw new FileValidationError(
        'Unsupported file type.'
      );
  }

  return {
    extension,
    mimeType: mimeMap[extension],
  };
}

// =====================================================
// PDF SECURITY INSPECTION
// =====================================================

async function inspectPDF(buffer) {

  const tempPdfPath = path.join(
    os.tmpdir(),
    `upload-${crypto.randomUUID()}.pdf`
  );

  const qdfPath = path.join(
    os.tmpdir(),
    `inspect-${crypto.randomUUID()}.qdf`
  );

  try {

    // -------------------------------------------------
    // 1. SAVE TEMPORARY PDF
    // -------------------------------------------------

    await fs.promises.writeFile(
      tempPdfPath,
      buffer,
      {
        flag: 'wx',
        mode: 0o600,
      }
    );

    // -------------------------------------------------
    // 2. VALIDATE PDF STRUCTURE
    // -------------------------------------------------

    try {
      await execFileAsync(
        QPDF_PATH,
        [
          '--warning-exit-0',
          '--check',
          tempPdfPath,
        ],
        {
          timeout: 15000,
          maxBuffer: 20 * 1024 * 1024,
          windowsHide: true,
        }
      );
    } catch (error) {

      // Missing qpdf installation is a server error,
      // not an invalid user-uploaded PDF.

      if (error.code === 'ENOENT') {
        throw error;
      }

      throw new FileValidationError(
        'Invalid or damaged PDF structure.'
      );
    }

    // -------------------------------------------------
    // 3. DECODE PDF STREAMS
    // -------------------------------------------------

    try {
      await execFileAsync(
        QPDF_PATH,
        [
          '--qdf',
          '--object-streams=disable',
          '--decode-level=specialized',
          tempPdfPath,
          qdfPath,
        ],
        {
          timeout: 30000,
          maxBuffer: 20 * 1024 * 1024,
          windowsHide: true,
        }
      );
    } catch (error) {

      if (error.code === 'ENOENT') {
        throw error;
      }

      throw new FileValidationError(
        'Unable to decode PDF structure.'
      );
    }

    // -------------------------------------------------
    // 4. CHECK DECODED PDF SIZE
    // -------------------------------------------------

    const qdfStats = await fs.promises.stat(qdfPath);
//const originalFileSize = buffer.length;
//const decodedFileSize = qdfStats.size;

//console.log('Original PDF size:', formatFileSize(originalFileSize));
//console.log('Decoded PDF size:', formatFileSize(decodedFileSize));

//console.log(
//  'PDF expansion ratio:',
//   (decodedFileSize / originalFileSize).toFixed(2) + 'x'
//);
    if (qdfStats.size > MAX_QDF_SIZE) {
      throw new FileValidationError(
        'Decoded PDF exceeds allowed size.'
      );
    }

    const qdfBuffer = await fs.promises.readFile(qdfPath);

    const decodedContent = qdfBuffer.toString('latin1');

    // -------------------------------------------------
    // 5. EXTRACT READABLE PDF TEXT
    // -------------------------------------------------

    let extractedText = '';

    try {
      const result = await execFileAsync(
        PDFTOTEXT_PATH,
        [
          '-enc',
          'UTF-8',
          '-nopgbrk',
          tempPdfPath,
          '-',
        ],
        {
          timeout: 30000,
          maxBuffer: MAX_TEXT_BUFFER,
          encoding: 'utf8',
          windowsHide: true,
        }
      );

      extractedText = result.stdout || '';

    } catch (error) {

      if (error.code === 'ENOENT') {
        throw error;
      }

      throw new FileValidationError(
        'Unable to extract text from PDF.'
      );
    }

    // =================================================
    // 6. CHECK ACTUAL PDF ACTIVE ACTIONS
    // =================================================

    // Important:
    // Do not reject general words such as /AA, /JS,
    // HTML, JavaScript or alert() appearing in text.
    //
    // Detect actual PDF action dictionary structures.

    const activePdfPatterns = [

      // JavaScript action
      /\/S\s*\/JavaScript\b/i,

      // Launch action
      /\/S\s*\/Launch\b/i,

      // Submit form action
      /\/S\s*\/SubmitForm\b/i,

      // Import data action
      /\/S\s*\/ImportData\b/i,

    ];

    for (const pattern of activePdfPatterns) {

      if (pattern.test(decodedContent)) {
        throw new FileValidationError(
          `Prohibited PDF action detected: ${pattern}`
        );
      }
    }

    // -------------------------------------------------
    // 7. CHECK JAVASCRIPT PDF ACTION REFERENCES
    // -------------------------------------------------

    // /JS alone is not enough to reject a PDF.
    // It must be associated with a JavaScript action.

    const javascriptActionPattern =
      /\/S\s*\/JavaScript\b[\s\S]{0,2000}?\/JS\s*(?:\(|<|\d+\s+\d+\s+R)/i;

    if (javascriptActionPattern.test(decodedContent)) {
      throw new FileValidationError(
        'JavaScript action found inside PDF.'
      );
    }

    // =================================================
    // 8. CHECK SUSPICIOUS EXTRACTED TEXT
    // =================================================

    // These patterns do not reject ordinary words such as:
    // HTML, JavaScript, alert, script, document, etc.

    const suspiciousTextPatterns = [

      // Actual script element with content
      /<\s*script\b[^>]*>[\s\S]{0,2000}?<\s*\/\s*script\s*>/i,

      // PHP opening tag
      /<\?php\b/i,

      // PHP short echo
      /<\?=/i,

      // HTML tag with executable event handler
      /<\s*[a-z][a-z0-9-]*\b[^>]*\bon[a-z]+\s*=/i,

      // JavaScript URL in HTML attributes
      /<\s*[a-z][a-z0-9-]*\b[^>]*\b(?:href|src|action)\s*=\s*["']?\s*javascript\s*:/i,

    ];

    for (const pattern of suspiciousTextPatterns) {

      if (pattern.test(extractedText)) {
        throw new FileValidationError(
          `Suspicious executable content found: ${pattern}`
        );
      }
    }

    return true;

  } finally {

    // -------------------------------------------------
    // 9. CLEAN TEMPORARY FILES
    // -------------------------------------------------

    await fs.promises.unlink(tempPdfPath).catch(() => {});
    await fs.promises.unlink(qdfPath).catch(() => {});
  }
}

// =====================================================
// RESOLVE UPLOADER ID
// =====================================================

async function getUploaderId(req) {

  // Use your authenticated CMS user ID.
  // Adjust this property if your authentication
  // middleware stores the ID elsewhere.

  /*const id = Number(
    req.user?.sub ??
    req.session?.user?.id ??
    0
  );

  if (
    !Number.isSafeInteger(id) ||
    id <= 0
  ) {
    throw new FileValidationError(
      'Authenticated uploader ID not found.'
    );
  }*/
 const id = 1;
  return id;
}

// =====================================================
// MAIN UPLOAD HANDLER
// =====================================================

export default async function handler(req, res) {

  if (req.method !== 'POST') {

    res.setHeader('Allow', 'POST');

    return res.status(405).json({
      message: 'Method not allowed',
    });
  }

  const savedFiles = [];

  let connection = null;
  let transactionStarted = false;

  try {

    // -------------------------------------------------
    // 1. VALIDATE CONTENT TYPE
    // -------------------------------------------------

    const contentType =
      req.headers['content-type'] || '';

    if (
      !contentType.toLowerCase().startsWith(
        'multipart/form-data'
      )
    ) {
      return res.status(400).json({
        message: 'Content type must be multipart/form-data.',
      });
    }

    // -------------------------------------------------
    // 2. PARSE MULTIPART REQUEST
    // -------------------------------------------------

    await new Promise((resolve, reject) => {

      uploadFields(req, res, (error) => {

        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });

    const files = [
      ...(req.files?.file || []),
      ...(req.files?.files || []),
    ];

    if (!files.length) {
      return res.status(400).json({
        message: 'No files uploaded. Use field name file or files.',
      });
    }

    if (files.length > MAX_FILES) {
      return res.status(400).json({
        message: `Maximum ${MAX_FILES} files allowed.`,
      });
    }

    // -------------------------------------------------
    // 3. GET AUTHENTICATED USER ID
    // -------------------------------------------------

    const uploaderId = await getUploaderId(req);

    // -------------------------------------------------
    // 4. VALIDATE ALL FILES
    // -------------------------------------------------

    const validatedFiles = [];

    for (const file of files) {

      if (!file.buffer || file.size <= 0) {
        throw new FileValidationError(
          'Empty file is not allowed.'
        );
      }

      if (file.size > MAX_FILE_SIZE) {
        throw new FileValidationError(
          'File exceeds the maximum size of 10 MB.'
        );
      }

      const {
        extension,
        mimeType,
      } = validateFileSignature(file);

      // Do not trust browser MIME type.
      // The server-detected type is stored in database.

      if (
        file.mimetype &&
        file.mimetype !== mimeType &&
        file.mimetype !== 'application/octet-stream'
      ) {
        console.warn(
          'Client MIME differs from detected MIME:',
          file.mimetype,
          mimeType
        );
      }

      // -------------------------------------------------
      // PDF INSPECTION
      // -------------------------------------------------

      if (extension === '.pdf') {
        await inspectPDF(file.buffer);
      }

      validatedFiles.push({

        buffer: file.buffer,

        extension,

        mimeType,

        //size: formatFileSize(file.size),
        size: file.size,
        originalName: path.basename(
          file.originalname
        )
          .replace(/[\u0000-\u001f\u007f]/g, '')
          .slice(0, 255),

      });
    }

    // -------------------------------------------------
    // 5. CREATE UPLOAD DIRECTORY
    // -------------------------------------------------

    await fs.promises.mkdir(
      UPLOAD_DIR,
      {
        recursive: true,
        mode: 0o750,
      }
    );

    // -------------------------------------------------
    // 6. DATABASE CONNECTION
    // -------------------------------------------------

    connection = await pool.getConnection();

    await connection.beginTransaction();

    transactionStarted = true;

    // -------------------------------------------------
    // 7. SAVE FILES AND INSERT DATABASE RECORDS
    // -------------------------------------------------

    const uploadedFiles = [];

    for (const file of validatedFiles) {

      const uniqueFileName =
        `${crypto.randomUUID()}${file.extension}`;

      const destinationPath = path.join(
        UPLOAD_DIR,
        uniqueFileName
      );

      const relativePath =
        `/report_document/${uniqueFileName}`;

      // Save validated file.

      await fs.promises.writeFile(
        destinationPath,
        file.buffer,
        {
          flag: 'wx',
          mode: 0o640,
        }
      );

      savedFiles.push(destinationPath);

      // Insert database record.
      const [result] = await connection.execute(
        `INSERT INTO media_library
        (
          filename,
          original_name,
          file_path,
          file_type,
          file_size,
          uploaded_by
        )
        VALUES (?, ?, ?, ?, ?, ?)`,
        [
          uniqueFileName,
          file.originalName,
          relativePath,
          file.mimeType,
          file.size,
          uploaderId,
        ]
      );

      uploadedFiles.push({

        id: result.insertId,

        filename: uniqueFileName,

        original_name: file.originalName,

        file_path: relativePath,

        file_type: file.mimeType,

        file_size: file.size,

      });
    }

    // -------------------------------------------------
    // 8. COMMIT TRANSACTION
    // -------------------------------------------------

    await connection.commit();

    transactionStarted = false;

    // -------------------------------------------------
    // 9. SUCCESS RESPONSE
    // -------------------------------------------------

    return res.status(201).json({

      message: 'Files uploaded successfully',

      totalFiles: uploadedFiles.length,

      files: uploadedFiles,

    });

  } catch (error) {

    console.error(
      'Upload error:',
      error
    );

    // -------------------------------------------------
    // 10. ROLLBACK DATABASE
    // -------------------------------------------------

    if (
      connection &&
      transactionStarted
    ) {

      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error(
          'Database rollback error:',
          rollbackError
        );
      }
    }

    // -------------------------------------------------
    // 11. DELETE PARTIALLY SAVED FILES
    // -------------------------------------------------

    for (const filePath of savedFiles) {

      try {
        await fs.promises.unlink(filePath);
      } catch (unlinkError) {
        console.error(
          'File cleanup error:',
          unlinkError.message
        );
      }
    }

    // -------------------------------------------------
    // 12. HANDLE MULTER ERRORS
    // -------------------------------------------------

    if (error instanceof multer.MulterError) {

      if (error.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          message: 'File exceeds the maximum size of 10 MB.',
        });
      }

      if (
        error.code === 'LIMIT_FILE_COUNT' ||
        error.code === 'LIMIT_UNEXPECTED_FILE'
      ) {
        return res.status(400).json({
          message: 'Too many files or invalid upload field.',
        });
      }

      return res.status(400).json({
        message: error.message,
      });
    }

    // -------------------------------------------------
    // 13. HANDLE VALIDATION ERRORS
    // -------------------------------------------------

    if (error instanceof FileValidationError) {

      return res.status(400).json({
        message: error.message,
      });
    }

    // -------------------------------------------------
    // 14. HANDLE DATABASE ERRORS
    // -------------------------------------------------

    if (
      error.code === 'ER_NO_REFERENCED_ROW_2' ||
      error.code === 'ER_NO_REFERENCED_ROW'
    ) {
      return res.status(400).json({
        message: 'Invalid uploader ID. CMS user does not exist.',
      });
    }

    // -------------------------------------------------
    // 15. HANDLE SERVER ERRORS
    // -------------------------------------------------

    return res.status(500).json({
      message: 'Internal server error while uploading files.',
    });

  } finally {

    if (connection) {
      connection.release();
    }
  }
}
