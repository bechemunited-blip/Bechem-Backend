// utils/cloudinary.utils.js
"use strict";

const { v2: cloudinary } = require("cloudinary");
const { Readable } = require("stream");

/**
 * Cloudinary Configuration
 */
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_CLOUD_KEY,
  api_secret: process.env.CLOUDINARY_CLOUD_SECRET
});

/**
 * Cloudinary Utilities for Moleculer
 * Reusable across different platforms and entity types
 */
module.exports = {
  /**
   * Generate unique public ID
   */
  generatePublicId() {
    return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  },

  /**
   * Validate file type
   * @param {String} mimetype - File MIME type
   * @param {String} filename - File name
   * @param {Array} allowedExtensions - Optional custom allowed extensions
   * @returns {Boolean} Validation result
   */
  validateFileType(mimetype, filename, allowedExtensions = null) {
    const defaultAllowedTypes = /jpeg|jpg|png|gif|pdf|doc|docx/;
    const allowedTypes = allowedExtensions
      ? new RegExp(allowedExtensions.join('|'), 'i')
      : defaultAllowedTypes;

    const extname = allowedTypes.test(filename.toLowerCase());
    const mimetypeValid = allowedTypes.test(mimetype);

    if (!mimetypeValid || !extname) {
      const allowedList = allowedExtensions
        ? allowedExtensions.join(', ')
        : 'JPEG, JPG, PNG, GIF, PDF, DOC, DOCX';

      throw new Error(
        `Invalid file type. Only ${allowedList} files are allowed.`
      );
    }

    return true;
  },

  /**
   * Check file size
   * @param {Number} size - File size in bytes
   * @param {Number} maxSizeMB - Optional custom max size in MB (default: 10MB)
   * @returns {Boolean} Validation result
   */
  validateFileSize(size, maxSizeMB = 10) {
    const maxSize = maxSizeMB * 1024 * 1024;
    if (size > maxSize) {
      throw new Error(`File size exceeds ${maxSizeMB}MB limit`);
    }
    return true;
  },

  /**
   * Upload file buffer to Cloudinary
   * @param {Buffer} buffer - File buffer
   * @param {String} folder - Cloudinary folder path (e.g., "/bufc/users/avatars")
   * @param {Object} options - Additional Cloudinary options
   * @returns {Promise<Object>} Cloudinary upload result
   */
  async uploadBuffer(buffer, folder, options = {}) {
    return new Promise((resolve, reject) => {
      const publicId = options.public_id || this.generatePublicId();

      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder,
          public_id: publicId,
          resource_type: "auto",
          ...options
        },
        (error, result) => {
          if (error) {
            reject(error);
          } else {
            resolve({
              secure_url: result.secure_url,
              public_id: result.public_id,
              resource_type: result.resource_type,
              format: result.format,
              size: result.bytes
            });
          }
        }
      );

      // Convert buffer to stream and pipe to Cloudinary
      const bufferStream = Readable.from(buffer);
      bufferStream.pipe(uploadStream);
    });
  },

  /**
   * Upload base64 string to Cloudinary
   * @param {String} base64String - Base64 encoded file
   * @param {String} folder - Cloudinary folder path
   * @param {Object} options - Additional Cloudinary options
   * @returns {Promise<Object>} Cloudinary upload result
   */
  async uploadBase64(base64String, folder, options = {}) {
    const publicId = options.public_id || this.generatePublicId();

    try {
      const result = await cloudinary.uploader.upload(base64String, {
        folder,
        public_id: publicId,
        resource_type: "auto",
        ...options
      });

      return {
        secure_url: result.secure_url,
        public_id: result.public_id,
        resource_type: result.resource_type,
        format: result.format,
        size: result.bytes
      };
    } catch (error) {
      throw new Error(`Cloudinary upload failed: ${error.message}`);
    }
  },

  /**
   * Upload file from URL to Cloudinary
   * @param {String} url - File URL
   * @param {String} folder - Cloudinary folder path
   * @param {Object} options - Additional Cloudinary options
   * @returns {Promise<Object>} Cloudinary upload result
   */
  async uploadFromUrl(url, folder, options = {}) {
    const publicId = options.public_id || this.generatePublicId();

    try {
      const result = await cloudinary.uploader.upload(url, {
        folder,
        public_id: publicId,
        resource_type: "auto",
        ...options
      });

      return {
        secure_url: result.secure_url,
        public_id: result.public_id,
        resource_type: result.resource_type,
        format: result.format,
        size: result.bytes
      };
    } catch (error) {
      throw new Error(`Cloudinary upload from URL failed: ${error.message}`);
    }
  },

  /**
   * Delete file from Cloudinary
   * @param {String} publicId - Cloudinary public ID
   * @param {String} resourceType - Resource type (image, video, raw)
   * @returns {Promise<Object>} Deletion result
   */
  async deleteFile(publicId, resourceType = "image") {
    try {
      const result = await cloudinary.uploader.destroy(publicId, {
        resource_type: resourceType
      });
      return result;
    } catch (error) {
      throw new Error(`Cloudinary deletion failed: ${error.message}`);
    }
  },

  /**
   * Delete multiple files from Cloudinary
   * @param {Array<String>} publicIds - Array of Cloudinary public IDs
   * @param {String} resourceType - Resource type (image, video, raw)
   * @returns {Promise<Object>} Deletion results
   */
  async deleteMultipleFiles(publicIds, resourceType = "image") {
    try {
      const result = await cloudinary.api.delete_resources(publicIds, {
        resource_type: resourceType
      });
      return result;
    } catch (error) {
      throw new Error(`Cloudinary bulk deletion failed: ${error.message}`);
    }
  },

  /**
   * Extract public ID from Cloudinary URL
   * @param {String} url - Cloudinary secure URL
   * @returns {String|null} Public ID
   */
  extractPublicId(url) {
    if (!url) return null;

    try {
      // Extract public ID from URL
      // Example: https://res.cloudinary.com/cloud/image/upload/v123456/folder/file.jpg
      const matches = url.match(/\/v\d+\/(.+)\.\w+$/);
      return matches ? matches[1] : null;
    } catch (error) {
      return null;
    }
  },

  /**
   * Get file info from Cloudinary
   * @param {String} publicId - Cloudinary public ID
   * @param {String} resourceType - Resource type (image, video, raw)
   * @returns {Promise<Object>} File info
   */
  async getFileInfo(publicId, resourceType = "image") {
    try {
      const result = await cloudinary.api.resource(publicId, {
        resource_type: resourceType
      });
      return result;
    } catch (error) {
      throw new Error(`Failed to get file info: ${error.message}`);
    }
  },

  /**
   * Generate transformation URL for an image
   * @param {String} publicId - Cloudinary public ID
   * @param {Object} transformations - Transformation options
   * @returns {String} Transformed image URL
   */
  generateTransformationUrl(publicId, transformations = {}) {
    return cloudinary.url(publicId, transformations);
  },

  /**
   * Create folder structure helper
   * @param {String} basePath - Base path (e.g., "/bufc")
   * @param {String} entityType - Entity type (e.g., "users", "community")
   * @param {String} category - Category (e.g., "avatars", "covers")
   * @param {String} subcategory - Optional subcategory
   * @returns {String} Complete folder path
   */
  buildFolderPath(basePath, entityType, category, subcategory = null) {
    const parts = [basePath, entityType, category];
    if (subcategory) {
      parts.push(subcategory);
    }
    return parts.join('/');
  },

  /**
   * Upload with automatic folder structure
   * @param {Buffer|String} file - File buffer or base64 string
   * @param {Object} config - Configuration object
   * @param {String} config.basePath - Base path (e.g., "/bufc")
   * @param {String} config.entityType - Entity type
   * @param {String} config.category - Category
   * @param {String} config.subcategory - Optional subcategory
   * @param {String} config.uploadType - "buffer" or "base64"
   * @param {Object} config.options - Additional Cloudinary options
   * @returns {Promise<Object>} Upload result
   */
  async uploadWithFolderStructure(file, config) {
    const {
      basePath = process.env.CLOUDINARY_BASE_PATH || '/bufc',
      entityType,
      category,
      subcategory = null,
      uploadType = 'buffer',
      options = {}
    } = config;

    const folder = this.buildFolderPath(basePath, entityType, category, subcategory);

    if (uploadType === 'base64') {
      return await this.uploadBase64(file, folder, options);
    } else {
      return await this.uploadBuffer(file, folder, options);
    }
  }
};
