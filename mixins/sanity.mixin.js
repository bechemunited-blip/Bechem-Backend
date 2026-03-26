// mixins/sanity.mixin.js - BUFC Backend
// Reusable mixin providing Sanity client + GROQ helpers to services
// Usage: mixins: [SanityMixin("fanPost")]
"use strict";

const sanityClient = require("../config/sanity");

module.exports = function SanityMixin(documentType) {
  return {
    settings: {
      documentType,
      defaultPageSize: 20,
      maxPageSize: 100,
    },

    methods: {
      /**
       * Run a GROQ query
       * @param {string} groq - GROQ query string
       * @param {object} params - Query parameters
       */
      async sanityQuery(groq, params = {}) {
        return sanityClient.fetch(groq, params);
      },

      /**
       * Create a Sanity document with auto _type
       * @param {object} doc - Document fields (without _type)
       */
      async sanityCreate(doc) {
        return sanityClient.create({
          _type: documentType,
          ...doc,
        });
      },

      /**
       * Patch a Sanity document
       * @param {string} id - Document _id
       * @param {function} patchFn - Receives patch builder, must return it
       *   Example: (patch) => patch.set({ title: "new" }).inc({ count: 1 })
       */
      async sanityPatch(id, patchFn) {
        const patch = sanityClient.patch(id);
        return patchFn(patch).commit();
      },

      /**
       * Delete a Sanity document
       * @param {string} id - Document _id
       */
      async sanityDelete(id) {
        return sanityClient.delete(id);
      },

      /**
       * Paginated GROQ query matching the project's standard pagination envelope
       * @param {string} filter - GROQ filter (without *[])
       * @param {string} sort - GROQ order clause e.g. "_createdAt desc"
       * @param {number} page - Page number (1-based)
       * @param {number} pageSize - Items per page
       * @param {string} projection - GROQ projection e.g. "{ _id, title, content }"
       */
      async sanityPaginate(filter, sort, page, pageSize, projection = "") {
        const effectivePageSize = Math.min(
          pageSize || this.settings.defaultPageSize,
          this.settings.maxPageSize
        );
        const effectivePage = Math.max(page || 1, 1);
        const offset = (effectivePage - 1) * effectivePageSize;
        const end = offset + effectivePageSize;

        const orderClause = sort ? ` | order(${sort})` : "";
        const projectionClause = projection ? ` ${projection}` : "";

        const dataQuery = `*[${filter}]${orderClause} [${offset}...${end}]${projectionClause}`;
        const countQuery = `count(*[${filter}])`;

        const [data, total] = await Promise.all([
          sanityClient.fetch(dataQuery),
          sanityClient.fetch(countQuery),
        ]);

        const totalPages = Math.ceil(total / effectivePageSize);

        return {
          data,
          pagination: {
            page: effectivePage,
            pageSize: effectivePageSize,
            total,
            totalPages,
            hasNext: effectivePage < totalPages,
            hasPrev: effectivePage > 1,
          },
        };
      },

      /**
       * Start a Sanity transaction for atomic multi-document writes
       * Usage:
       *   const tx = this.sanityTransaction();
       *   tx.create({ _type: "pollVote", ... });
       *   tx.patch("pollId", p => p.inc({ totalVotes: 1 }));
       *   await tx.commit();
       */
      sanityTransaction() {
        return sanityClient.transaction();
      },

      /**
       * Get a single document by ID
       * @param {string} id - Document _id
       */
      async sanityGetById(id) {
        return sanityClient.getDocument(id);
      },
    },
  };
};
