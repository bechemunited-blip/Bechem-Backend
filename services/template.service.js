// services/template.service.js - BUFC Backend Template Service
// Handles email template management and rendering
"use strict";

const { MoleculerClientError } = require("moleculer").Errors;

module.exports = {
  name: "template",

  dependencies: ["template.model"],

  actions: {
    // ═══════════════════════════════════════════════
    // CREATE TEMPLATE (Admin Only)
    // ═══════════════════════════════════════════════

    create: {
      auth: "admin",
      params: {
        name: { type: "string" },
        subject: { type: "string" },
        content: { type: "string" },
        type: { type: "enum", values: ["email", "in_app"], default: "email" },
        category: {
          type: "enum",
          values: ["transactional", "notification", "marketing"],
          default: "transactional",
        },
        variables: { type: "array", optional: true },
        isActive: { type: "boolean", optional: true, default: true },
      },
      async handler(ctx) {
        const {
          name,
          subject,
          content,
          type,
          category,
          variables,
          isActive,
        } = ctx.params;

        // Check if template with same name exists
        const existing = await ctx.call("template.model.findOne", {
          query: { name },
        });

        if (existing) {
          throw new MoleculerClientError(
            `Template with name "${name}" already exists`,
            409,
            "TEMPLATE_EXISTS"
          );
        }

        // Create template
        const template = await ctx.call("template.model.insert", {
          entity: {
            name,
            subject,
            content,
            type,
            category,
            variables: variables || [],
            isActive: isActive !== undefined ? isActive : true,
            isSystem: false,
          },
        });

        this.logger.info(`✅ Template created: ${name}`);

        return {
          success: true,
          message: "Template created successfully",
          template,
        };
      },
    },

    // ═══════════════════════════════════════════════
    // GET TEMPLATE BY ID
    // ═══════════════════════════════════════════════

    get: {
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const { id } = ctx.params;

        const template = await ctx.call("template.model.get", { id });

        if (!template) {
          throw new MoleculerClientError(
            "Template not found",
            404,
            "TEMPLATE_NOT_FOUND"
          );
        }

        return {
          success: true,
          template,
        };
      },
    },

    // ═══════════════════════════════════════════════
    // GET TEMPLATE BY NAME
    // ═══════════════════════════════════════════════

    getByName: {
      params: {
        name: { type: "string" },
      },
      async handler(ctx) {
        const { name } = ctx.params;

        const template = await ctx.call("template.model.findOne", {
          query: { name },
        });

        if (!template) {
          throw new MoleculerClientError(
            `Template "${name}" not found`,
            404,
            "TEMPLATE_NOT_FOUND"
          );
        }

        return {
          success: true,
          template,
        };
      },
    },

    // ═══════════════════════════════════════════════
    // LIST TEMPLATES
    // ═══════════════════════════════════════════════

    list: {
      params: {
        page: { type: "number", optional: true, default: 1, positive: true, integer: true, convert: true },
        limit: { type: "number", optional: true, default: 20, positive: true, integer: true, min: 1, max: 100, convert: true },
        type: { type: "string", optional: true },
        category: { type: "string", optional: true },
        isActive: { type: "boolean", optional: true, convert: true },
      },
      async handler(ctx) {
        const page = parseInt(ctx.params.page) || 1;
        const limit = parseInt(ctx.params.limit) || 20;
        const { type, category, isActive } = ctx.params;
        // Build query
        const query = {};
        if (type) query.type = type;
        if (category) query.category = category;
        if (isActive !== undefined) query.isActive = isActive;

        // Calculate pagination
        const offset = (page - 1) * limit;

        // Get templates
        const templates = await ctx.call("template.model.find", {
          query,
          limit,
          offset,
          sort: "-createdAt",
        });

        // Get total count
        const total = await ctx.call("template.model.count", { query });

        return {
          success: true,
          templates,
          pagination: {
            page,
            limit,
            total,
            pages: Math.ceil(total / limit),
          },
        };
      },
    },

    // ═══════════════════════════════════════════════
    // UPDATE TEMPLATE (Admin Only)
    // ═══════════════════════════════════════════════

    update: {
      auth: "admin",
      params: {
        id: { type: "string" },
        subject: { type: "string", optional: true },
        content: { type: "string", optional: true },
        variables: { type: "array", optional: true },
        isActive: { type: "boolean", optional: true },
      },
      async handler(ctx) {
        const { id, subject, content, variables, isActive } = ctx.params;

        // Check if template exists
        const template = await ctx.call("template.model.get", { id });

        if (!template) {
          throw new MoleculerClientError(
            "Template not found",
            404,
            "TEMPLATE_NOT_FOUND"
          );
        }

        // Prevent updating system templates
        if (template.isSystem) {
          throw new MoleculerClientError(
            "Cannot update system templates",
            403,
            "SYSTEM_TEMPLATE"
          );
        }

        // Build updates
        const updates = {};
        if (subject) updates.subject = subject;
        if (content) updates.content = content;
        if (variables) updates.variables = variables;
        if (isActive !== undefined) updates.isActive = isActive;

        // Update template
        const updated = await ctx.call("template.model.updateById", {
          id,
          ...updates,
        });

        this.logger.info(`✅ Template updated: ${template.name}`);

        return {
          success: true,
          message: "Template updated successfully",
          template: updated,
        };
      },
    },

    // ═══════════════════════════════════════════════
    // DELETE TEMPLATE (Admin Only)
    // ═══════════════════════════════════════════════

    delete: {
      auth: "admin",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const { id } = ctx.params;

        // Check if template exists
        const template = await ctx.call("template.model.get", { id });

        if (!template) {
          throw new MoleculerClientError(
            "Template not found",
            404,
            "TEMPLATE_NOT_FOUND"
          );
        }

        // Prevent deleting system templates
        if (template.isSystem) {
          throw new MoleculerClientError(
            "Cannot delete system templates",
            403,
            "SYSTEM_TEMPLATE"
          );
        }

        // Delete template
        await ctx.call("template.model.remove", { id });

        this.logger.info(`✅ Template deleted: ${template.name}`);

        return {
          success: true,
          message: "Template deleted successfully",
        };
      },
    },

    // ═══════════════════════════════════════════════
    // RENDER TEMPLATE
    // ═══════════════════════════════════════════════

    render: {
      params: {
        templateName: { type: "string" },
        variables: { type: "object", optional: true },
      },
      async handler(ctx) {
        const { templateName, variables = {} } = ctx.params;

        // Get template
        const template = await ctx.call("template.model.findOne", {
          query: { name: templateName, isActive: true },
        });

        if (!template) {
          throw new MoleculerClientError(
            `Template "${templateName}" not found or inactive`,
            404,
            "TEMPLATE_NOT_FOUND"
          );
        }

        // Render content
        const renderedContent = this.renderTemplate(template.content, variables);
        const renderedSubject = this.renderTemplate(template.subject, variables);

        return {
          success: true,
          subject: renderedSubject,
          content: renderedContent,
        };
      },
    },
  },

  // ═══════════════════════════════════════════════
  // METHODS
  // ═══════════════════════════════════════════════

  methods: {
    /**
     * Simple template rendering (replaces {{variable}} with value)
     */
    renderTemplate(template, variables = {}) {
      let rendered = template;

      for (const [key, value] of Object.entries(variables)) {
        const regex = new RegExp(`{{${key}}}`, "g");
        rendered = rendered.replace(regex, value);
      }

      return rendered;
    },

    /**
     * Extract variables from template content
     */
    extractVariables(content) {
      const regex = /{{(\w+)}}/g;
      const variables = [];
      let match;

      while ((match = regex.exec(content)) !== null) {
        const varName = match[1];
        if (!variables.find((v) => v.name === varName)) {
          variables.push({
            name: varName,
            description: `Variable: ${varName}`,
            required: true,
          });
        }
      }

      return variables;
    },
  },

  // ═══════════════════════════════════════════════
  // LIFECYCLE HOOKS
  // ═══════════════════════════════════════════════

  started() {
    this.logger.info("✅ Template service started");
  },
};