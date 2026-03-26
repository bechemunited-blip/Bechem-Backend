// services/media.service.js
"use strict";

const { MoleculerClientError } = require("moleculer").Errors;
const cloudinaryUtils = require("../utils/cloudinary.utils");

/**
 * Media Upload Service
 * Handles file uploads to Cloudinary with support for images, videos, and documents
 *
 * Based on Moleculer official docs:
 * https://moleculer.services/docs/0.14/moleculer-web.html#File-upload-aliases
 */
module.exports = {
  name: "media",

  dependencies: [],

  settings: {
    fileTypes: {
      image: {
        maxSize: 10, // MB
        formats: ["jpg", "jpeg", "png", "gif", "webp"],
        category: "images",
      },
      video: {
        maxSize: 100, // MB
        formats: ["mp4", "mov", "avi", "webm"],
        category: "videos",
      },
      document: {
        maxSize: 20, // MB
        formats: ["pdf", "doc", "docx", "txt", "xls", "xlsx"],
        category: "documents",
      },
      audio: {
        maxSize: 20, // MB
        formats: ["mp3", "wav", "ogg"],
        category: "audio",
      },
    },

    basePath: process.env.CLOUDINARY_BASE_PATH || "/bufc",
  },

  actions: {
    /**
     * Upload single file - Multipart handler
     *
     * According to Moleculer docs:
     * - ctx.params is the Stream (file content)
     * - ctx.meta.$multipart contains text form fields
     * - ctx.meta.filename contains the filename
     * - ctx.meta.mimetype contains the mime type
     */
    upload: {
      auth: "required",
      async handler(ctx) {
        const user = ctx.meta.user;

        this.logger.info("Upload action called");
        this.logger.info("Stream exists:", !!ctx.params);
        this.logger.info("ctx.meta.filename:", ctx.meta.filename);
        this.logger.info("ctx.meta.mimetype:", ctx.meta.mimetype);
        this.logger.info("ctx.meta.fieldname:", ctx.meta.fieldname);
        this.logger.info("ctx.meta.$multipart:", ctx.meta.$multipart);

        try {
          // Validate filename exists (this is set by busboy)
          if (!ctx.meta.filename) {
            throw new MoleculerClientError(
              "No file received. Please ensure: (1) Field name is 'file', (2) Field type is 'File' not 'Text', (3) A file is actually selected in Postman",
              400,
              "NO_FILENAME"
            );
          }

          // Get metadata from $multipart (text form fields)
          const metadata = ctx.meta.$multipart || {};

          const {
            type = "image",
            entityType,
            category,
            subcategory,
            public_id,
          } = metadata;

          // Validate required fields
          if (!entityType || !category) {
            throw new MoleculerClientError(
              "entityType and category are required in form fields",
              400,
              "MISSING_PARAMS"
            );
          }

          // Stream to buffer using proper Promise handling
          const buffer = await new Promise((resolve, reject) => {
            const chunks = [];

            ctx.params.on('data', (chunk) => {
              chunks.push(chunk);
            });

            ctx.params.on('end', () => {
              resolve(Buffer.concat(chunks));
            });

            ctx.params.on('error', (err) => {
              this.logger.error("Stream error:", err);
              reject(err);
            });
          });

          this.logger.info(`File buffered: ${buffer.length} bytes`);

          // Validate we got data
          if (buffer.length === 0) {
            throw new MoleculerClientError(
              "File is empty. Please select a valid file.",
              400,
              "EMPTY_FILE"
            );
          }

          // Get file info from ctx.meta (set by busboy)
          const filename = ctx.meta.filename;
          const mimetype = ctx.meta.mimetype;

          this.logger.info(`Processing: ${filename}, MIME: ${mimetype}, Size: ${buffer.length} bytes`);

          // Validate file type
          const config = this.settings.fileTypes[type];
          if (!config) {
            throw new MoleculerClientError(
              `Invalid file type: ${type}. Must be one of: image, video, document, audio`,
              400,
              "INVALID_TYPE"
            );
          }

          cloudinaryUtils.validateFileSize(buffer.length, config.maxSize);
          cloudinaryUtils.validateFileType(mimetype, filename, config.formats);

          // Upload to Cloudinary
          const result = await cloudinaryUtils.uploadWithFolderStructure(
            buffer,
            {
              basePath: this.settings.basePath,
              entityType,
              category,
              subcategory,
              uploadType: "buffer",
              options: {
                public_id,
                tags: [`user:${user.id}`, `type:${type}`],
              },
            }
          );

          this.logger.info(`File uploaded by ${user.email || user.id}: ${result.public_id}`);

          // Emit event for tracking
          ctx.emit("media.uploaded", {
            userId: user.id,
            fileId: result.public_id,
            fileUrl: result.secure_url,
            type,
            category,
            size: result.size,
          });

          return {
            success: true,
            file: {
              id: result.public_id,
              url: result.secure_url,
              format: result.format,
              resourceType: result.resource_type,
              size: result.size,
            },
          };
        } catch (error) {
          this.logger.error("File upload failed:", error);

          throw new MoleculerClientError(
            error.message || "File upload failed",
            error.code || 400,
            error.type || "UPLOAD_FAILED"
          );
        }
      },
    },

    /**
     * Upload from base64 string
     */
    uploadBase64: {
      auth: "required",
      params: {
        base64String: "string",
        type: {
          type: "enum",
          values: ["image", "video", "document", "audio"],
          optional: true,
          default: "image",
        },
        entityType: "string",
        category: "string",
        subcategory: { type: "string", optional: true },
        public_id: { type: "string", optional: true },
      },
      async handler(ctx) {
        const user = ctx.meta.user;
        const {
          base64String,
          type,
          entityType,
          category,
          subcategory,
          public_id,
        } = ctx.params;

        try {
          const result = await cloudinaryUtils.uploadWithFolderStructure(
            base64String,
            {
              basePath: this.settings.basePath,
              entityType,
              category,
              subcategory,
              uploadType: "base64",
              options: {
                public_id,
                tags: [`user:${user.id}`, `type:${type}`],
              },
            }
          );

          this.logger.info(`Base64 file uploaded by ${user.email || user.id}: ${result.public_id}`);

          ctx.emit("media.uploaded", {
            userId: user.id,
            fileId: result.public_id,
            fileUrl: result.secure_url,
            type,
            category,
            size: result.size,
          });

          return {
            success: true,
            file: {
              id: result.public_id,
              url: result.secure_url,
              format: result.format,
              resourceType: result.resource_type,
              size: result.size,
            },
          };
        } catch (error) {
          this.logger.error("Base64 upload failed:", error);
          throw new MoleculerClientError(
            error.message || "Upload failed",
            400,
            "UPLOAD_FAILED"
          );
        }
      },
    },

    /**
     * Delete file from Cloudinary
     */
    delete: {
      auth: "required",
      params: {
        publicId: "string",
        resourceType: {
          type: "enum",
          values: ["image", "video", "raw"],
          optional: true,
          default: "image",
        },
      },
      async handler(ctx) {
        const user = ctx.meta.user;
        const { publicId, resourceType } = ctx.params;

        try {
          const result = await cloudinaryUtils.deleteFile(publicId, resourceType);

          this.logger.info(`File deleted by ${user.email || user.id}: ${publicId}`);

          ctx.emit("media.deleted", {
            userId: user.id,
            fileId: publicId,
          });

          return {
            success: result.result === "ok",
            message: result.result === "ok" ? "File deleted successfully" : "File not found",
          };
        } catch (error) {
          this.logger.error("File deletion failed:", error);
          throw new MoleculerClientError("File deletion failed", 500, "DELETE_FAILED");
        }
      },
    },

    /**
     * Get file info from Cloudinary
     */
    getInfo: {
      params: {
        publicId: "string",
        resourceType: { type: "string", optional: true, default: "image" },
      },
      async handler(ctx) {
        const { publicId, resourceType } = ctx.params;

        try {
          const info = await cloudinaryUtils.getFileInfo(publicId, resourceType);

          return {
            success: true,
            file: {
              id: info.public_id,
              url: info.secure_url,
              format: info.format,
              resourceType: info.resource_type,
              size: info.bytes,
              width: info.width,
              height: info.height,
              createdAt: info.created_at,
            },
          };
        } catch (error) {
          throw new MoleculerClientError("File not found", 404, "FILE_NOT_FOUND");
        }
      },
    },

    /**
     * Generate transformation URL for an image
     */
    getTransformedUrl: {
      params: {
        publicId: "string",
        transformations: { type: "object", optional: true },
      },
      async handler(ctx) {
        const { publicId, transformations } = ctx.params;

        const url = cloudinaryUtils.generateTransformationUrl(
          publicId,
          transformations || {}
        );

        return {
          success: true,
          url,
        };
      },
    },
  },

  async started() {
    this.logger.info("=".repeat(60));
    this.logger.info("Media Service Started - Using Cloudinary Utils");
    this.logger.info("=".repeat(60));
    this.logger.info(`Base path: ${this.settings.basePath}`);
    this.logger.info("Supported types: image, video, document, audio");
    this.logger.info("");
    this.logger.info("IMPORTANT Postman Configuration:");
    this.logger.info("   1. Field name MUST be 'file' (lowercase)");
    this.logger.info("   2. Field type MUST be 'File', NOT 'Text'");
    this.logger.info("   3. Text fields (type, entityType, etc.) BEFORE file field");
    this.logger.info("=".repeat(60));
  },
};
