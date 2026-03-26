// services/comments.service.js - BUFC Backend
// Polymorphic comments + replies + likes (stored in Sanity)
"use strict";

const { MoleculerClientError } = require("moleculer").Errors;
const SanityMixin = require("../mixins/sanity.mixin");

const VALID_ENTITY_TYPES = ["fan_post", "community_project"];

module.exports = {
  name: "comments",

  mixins: [SanityMixin("comment")],

  actions: {
    // ═══════════════════════════════════════════════
    // PUBLIC: LIST COMMENTS FOR AN ENTITY
    // ═══════════════════════════════════════════════

    list: {
      rest: "GET /",
      params: {
        entityType: { type: "enum", values: VALID_ENTITY_TYPES },
        entityId: { type: "string" },
        page: { type: "number", integer: true, min: 1, default: 1, convert: true },
        pageSize: { type: "number", integer: true, min: 1, max: 100, default: 20, convert: true },
      },
      async handler(ctx) {
        const { entityType, entityId, page, pageSize } = ctx.params;

        try {
          // Fetch top-level comments (no parentCommentId)
          const filter = `_type == "comment" && entityType == "${entityType}" && entityId == "${entityId}" && !defined(parentCommentId) && status == "active" && isHidden != true`;

          const result = await this.sanityPaginate(
            filter,
            "_createdAt desc",
            page,
            pageSize
          );

          // Fetch replies for each top-level comment
          if (result.data.length > 0) {
            const parentIds = result.data.map((c) => c._id);
            const replies = await this.sanityQuery(
              `*[_type == "comment" && parentCommentId in $parentIds && status == "active" && isHidden != true] | order(_createdAt asc)`,
              { parentIds }
            );

            // Group replies by parent
            const repliesByParent = {};
            for (const reply of replies) {
              if (!repliesByParent[reply.parentCommentId]) {
                repliesByParent[reply.parentCommentId] = [];
              }
              repliesByParent[reply.parentCommentId].push(reply);
            }

            // Attach replies to their parents
            result.data = result.data.map((comment) => ({
              ...comment,
              replies: repliesByParent[comment._id] || [],
            }));
          }

          return { success: true, ...result };
        } catch (error) {
          this.logger.error("Failed to list comments:", error);
          throw new MoleculerClientError("Failed to fetch comments", 500, "FETCH_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // AUTHENTICATED: CREATE COMMENT
    // ═══════════════════════════════════════════════

    create: {
      rest: "POST /",
      auth: "required",
      params: {
        content: { type: "string", min: 1, max: 300, trim: true },
        entityType: { type: "enum", values: VALID_ENTITY_TYPES },
        entityId: { type: "string" },
        parentCommentId: { type: "string", optional: true },
      },
      async handler(ctx) {
        const { content, entityType, entityId, parentCommentId } = ctx.params;
        const user = ctx.meta.user;

        try {
          // If replying, verify parent comment exists
          if (parentCommentId) {
            const parent = await this.sanityGetById(parentCommentId);
            if (!parent || parent._type !== "comment" || parent.status !== "active") {
              throw new MoleculerClientError("Parent comment not found", 404, "NOT_FOUND");
            }
            // Only allow 1 level of nesting
            if (parent.parentCommentId) {
              throw new MoleculerClientError(
                "Cannot reply to a reply. Please reply to the original comment.",
                400,
                "NESTING_LIMIT"
              );
            }
          }

          const comment = await this.sanityCreate({
            content,
            authorId: user.id,
            authorName: user.name || user.email,
            entityType,
            entityId,
            parentCommentId: parentCommentId || null,
            likes: [],
            likesCount: 0,
            isHidden: false,
            status: "active",
          });

          // Increment commentsCount on the parent entity (fan post)
          if (entityType === "fan_post") {
            try {
              await this.sanityPatch(entityId, (patch) => patch.inc({ commentsCount: 1 }));
            } catch (patchErr) {
              this.logger.warn("Failed to increment commentsCount on post:", patchErr.message);
            }
          }

          ctx.emit("comment.created", {
            commentId: comment._id,
            entityType,
            entityId,
            authorId: user.id,
            authorName: user.name || user.email,
            isReply: !!parentCommentId,
            parentCommentId,
          });

          return { success: true, message: "Comment added", data: comment };
        } catch (error) {
          if (error.code === 404 || error.code === 400) throw error;
          this.logger.error("Failed to create comment:", error);
          throw new MoleculerClientError("Failed to create comment", 500, "CREATE_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // AUTHENTICATED: UPDATE OWN COMMENT
    // ═══════════════════════════════════════════════

    update: {
      rest: "PATCH /:id",
      auth: "required",
      params: {
        id: { type: "string" },
        content: { type: "string", min: 1, max: 300, trim: true },
      },
      async handler(ctx) {
        const { id, content } = ctx.params;
        const user = ctx.meta.user;

        try {
          const comment = await this.sanityGetById(id);

          if (!comment || comment._type !== "comment" || comment.status === "deleted") {
            throw new MoleculerClientError("Comment not found", 404, "NOT_FOUND");
          }

          if (comment.authorId !== user.id && user.role !== "admin") {
            throw new MoleculerClientError("You can only edit your own comments", 403, "FORBIDDEN");
          }

          const updated = await this.sanityPatch(id, (patch) => patch.set({ content }));

          return { success: true, message: "Comment updated", data: updated };
        } catch (error) {
          if (error.code === 404 || error.code === 403) throw error;
          this.logger.error("Failed to update comment:", error);
          throw new MoleculerClientError("Failed to update comment", 500, "UPDATE_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // AUTHENTICATED: DELETE OWN COMMENT (soft)
    // ═══════════════════════════════════════════════

    delete: {
      rest: "DELETE /:id",
      auth: "required",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const { id } = ctx.params;
        const user = ctx.meta.user;

        try {
          const comment = await this.sanityGetById(id);

          if (!comment || comment._type !== "comment" || comment.status === "deleted") {
            throw new MoleculerClientError("Comment not found", 404, "NOT_FOUND");
          }

          if (comment.authorId !== user.id && user.role !== "admin") {
            throw new MoleculerClientError("You can only delete your own comments", 403, "FORBIDDEN");
          }

          await this.sanityPatch(id, (patch) => patch.set({ status: "deleted" }));

          // Decrement commentsCount on the parent entity
          if (comment.entityType === "fan_post") {
            try {
              await this.sanityPatch(comment.entityId, (patch) => patch.dec({ commentsCount: 1 }));
            } catch (patchErr) {
              this.logger.warn("Failed to decrement commentsCount on post:", patchErr.message);
            }
          }

          return { success: true, message: "Comment deleted" };
        } catch (error) {
          if (error.code === 404 || error.code === 403) throw error;
          this.logger.error("Failed to delete comment:", error);
          throw new MoleculerClientError("Failed to delete comment", 500, "DELETE_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // AUTHENTICATED: TOGGLE LIKE
    // ═══════════════════════════════════════════════

    like: {
      rest: "POST /:id/like",
      auth: "required",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const { id } = ctx.params;
        const userId = ctx.meta.user.id;

        try {
          const comment = await this.sanityGetById(id);

          if (!comment || comment._type !== "comment" || comment.status !== "active") {
            throw new MoleculerClientError("Comment not found", 404, "NOT_FOUND");
          }

          const alreadyLiked = (comment.likes || []).includes(userId);

          if (alreadyLiked) {
            await this.sanityPatch(id, (patch) =>
              patch.unset([`likes[@ == "${userId}"]`]).dec({ likesCount: 1 })
            );
            return { success: true, message: "Comment unliked", liked: false };
          } else {
            await this.sanityPatch(id, (patch) =>
              patch
                .setIfMissing({ likes: [] })
                .insert("after", "likes[-1]", [userId])
                .inc({ likesCount: 1 })
            );
            return { success: true, message: "Comment liked", liked: true };
          }
        } catch (error) {
          if (error.code === 404) throw error;
          this.logger.error("Failed to toggle comment like:", error);
          throw new MoleculerClientError("Failed to toggle like", 500, "LIKE_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: HIDE COMMENT
    // ═══════════════════════════════════════════════

    hide: {
      rest: "POST /:id/hide",
      auth: "admin",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const { id } = ctx.params;

        try {
          const comment = await this.sanityGetById(id);

          if (!comment || comment._type !== "comment" || comment.status === "deleted") {
            throw new MoleculerClientError("Comment not found", 404, "NOT_FOUND");
          }

          const newHidden = !comment.isHidden;
          await this.sanityPatch(id, (patch) =>
            patch.set({
              isHidden: newHidden,
              status: newHidden ? "hidden" : "active",
            })
          );

          return {
            success: true,
            message: newHidden ? "Comment hidden" : "Comment visible",
            isHidden: newHidden,
          };
        } catch (error) {
          if (error.code === 404) throw error;
          this.logger.error("Failed to toggle comment hide:", error);
          throw new MoleculerClientError("Failed to toggle hide", 500, "HIDE_FAILED");
        }
      },
    },
  },

  started() {
    this.logger.info("Comments service started");
  },
};
