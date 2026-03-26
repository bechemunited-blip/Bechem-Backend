// services/community-posts.service.js - BUFC Backend
// Fan wall posts: create, read, like, flag, pin, hide
"use strict";

const { MoleculerClientError } = require("moleculer").Errors;
const SanityMixin = require("../mixins/sanity.mixin");

const FLAG_AUTO_HIDE_THRESHOLD = 5;

module.exports = {
  name: "community-posts",

  mixins: [SanityMixin("fanPost")],

  actions: {
    // ═══════════════════════════════════════════════
    // PUBLIC: LIST FAN POSTS
    // ═══════════════════════════════════════════════

    list: {
      rest: "GET /",
      params: {
        page: { type: "number", integer: true, min: 1, default: 1, convert: true },
        pageSize: { type: "number", integer: true, min: 1, max: 100, default: 20, convert: true },
        fixtureId: { type: "string", optional: true },
      },
      async handler(ctx) {
        const { page, pageSize, fixtureId } = ctx.params;

        try {
          let filter = `_type == "fanPost" && status == "active" && isHidden != true`;
          if (fixtureId) {
            filter += ` && fixtureId == "${fixtureId}"`;
          }

          const result = await this.sanityPaginate(
            filter,
            "isPinned desc, _createdAt desc",
            page,
            pageSize
          );

          return { success: true, ...result };
        } catch (error) {
          this.logger.error("Failed to list fan posts:", error);
          throw new MoleculerClientError("Failed to fetch fan posts", 500, "FETCH_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // PUBLIC: GET SINGLE POST
    // ═══════════════════════════════════════════════

    get: {
      rest: "GET /:id",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const { id } = ctx.params;

        try {
          const post = await this.sanityGetById(id);

          if (!post || post._type !== "fanPost" || post.status === "deleted") {
            throw new MoleculerClientError("Post not found", 404, "NOT_FOUND");
          }

          return { success: true, data: post };
        } catch (error) {
          if (error.code === 404) throw error;
          this.logger.error("Failed to get fan post:", error);
          throw new MoleculerClientError("Failed to fetch post", 500, "FETCH_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // AUTHENTICATED: CREATE POST
    // ═══════════════════════════════════════════════

    create: {
      rest: "POST /",
      auth: "required",
      params: {
        content: { type: "string", min: 1, max: 500, trim: true },
        imageUrl: { type: "url", optional: true },
        fixtureId: { type: "string", optional: true },
      },
      async handler(ctx) {
        const { content, imageUrl, fixtureId } = ctx.params;
        const user = ctx.meta.user;

        try {
          const post = await this.sanityCreate({
            content,
            authorId: user.id,
            authorName: user.name || user.email,
            imageUrl: imageUrl || null,
            fixtureId: fixtureId || null,
            likes: [],
            likesCount: 0,
            commentsCount: 0,
            flaggedBy: [],
            flagCount: 0,
            isPinned: false,
            isHidden: false,
            status: "active",
          });

          this.logger.info(`New fan post created by ${user.name || user.email}`);

          ctx.emit("fan-post.created", {
            postId: post._id,
            authorId: user.id,
            authorName: user.name || user.email,
            contentPreview: content.substring(0, 100),
          });

          return { success: true, message: "Post created successfully", data: post };
        } catch (error) {
          this.logger.error("Failed to create fan post:", error);
          throw new MoleculerClientError("Failed to create post", 500, "CREATE_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // AUTHENTICATED: UPDATE OWN POST
    // ═══════════════════════════════════════════════

    update: {
      rest: "PATCH /:id",
      auth: "required",
      params: {
        id: { type: "string" },
        content: { type: "string", min: 1, max: 500, trim: true, optional: true },
        imageUrl: { type: "url", optional: true, nullable: true },
      },
      async handler(ctx) {
        const { id, content, imageUrl } = ctx.params;
        const user = ctx.meta.user;

        try {
          const post = await this.sanityGetById(id);

          if (!post || post._type !== "fanPost" || post.status === "deleted") {
            throw new MoleculerClientError("Post not found", 404, "NOT_FOUND");
          }

          if (post.authorId !== user.id && user.role !== "admin") {
            throw new MoleculerClientError("You can only edit your own posts", 403, "FORBIDDEN");
          }

          const updates = {};
          if (content !== undefined) updates.content = content;
          if (imageUrl !== undefined) updates.imageUrl = imageUrl;

          const updated = await this.sanityPatch(id, (patch) => patch.set(updates));

          return { success: true, message: "Post updated", data: updated };
        } catch (error) {
          if (error.code === 404 || error.code === 403) throw error;
          this.logger.error("Failed to update fan post:", error);
          throw new MoleculerClientError("Failed to update post", 500, "UPDATE_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // AUTHENTICATED: DELETE OWN POST (soft)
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
          const post = await this.sanityGetById(id);

          if (!post || post._type !== "fanPost" || post.status === "deleted") {
            throw new MoleculerClientError("Post not found", 404, "NOT_FOUND");
          }

          if (post.authorId !== user.id && user.role !== "admin") {
            throw new MoleculerClientError("You can only delete your own posts", 403, "FORBIDDEN");
          }

          await this.sanityPatch(id, (patch) => patch.set({ status: "deleted" }));

          return { success: true, message: "Post deleted" };
        } catch (error) {
          if (error.code === 404 || error.code === 403) throw error;
          this.logger.error("Failed to delete fan post:", error);
          throw new MoleculerClientError("Failed to delete post", 500, "DELETE_FAILED");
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
          const post = await this.sanityGetById(id);

          if (!post || post._type !== "fanPost" || post.status !== "active") {
            throw new MoleculerClientError("Post not found", 404, "NOT_FOUND");
          }

          const alreadyLiked = (post.likes || []).includes(userId);

          if (alreadyLiked) {
            // Unlike
            await this.sanityPatch(id, (patch) =>
              patch
                .unset([`likes[@ == "${userId}"]`])
                .dec({ likesCount: 1 })
            );
            return { success: true, message: "Post unliked", liked: false };
          } else {
            // Like
            await this.sanityPatch(id, (patch) =>
              patch
                .setIfMissing({ likes: [] })
                .insert("after", "likes[-1]", [userId])
                .inc({ likesCount: 1 })
            );
            return { success: true, message: "Post liked", liked: true };
          }
        } catch (error) {
          if (error.code === 404) throw error;
          this.logger.error("Failed to toggle like:", error);
          throw new MoleculerClientError("Failed to toggle like", 500, "LIKE_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // AUTHENTICATED: FLAG POST
    // ═══════════════════════════════════════════════

    flag: {
      rest: "POST /:id/flag",
      auth: "required",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const { id } = ctx.params;
        const userId = ctx.meta.user.id;

        try {
          const post = await this.sanityGetById(id);

          if (!post || post._type !== "fanPost" || post.status !== "active") {
            throw new MoleculerClientError("Post not found", 404, "NOT_FOUND");
          }

          if ((post.flaggedBy || []).includes(userId)) {
            throw new MoleculerClientError("You have already flagged this post", 400, "ALREADY_FLAGGED");
          }

          const newFlagCount = (post.flagCount || 0) + 1;
          const shouldAutoHide = newFlagCount >= FLAG_AUTO_HIDE_THRESHOLD;

          const patchOps = (patch) => {
            let p = patch
              .setIfMissing({ flaggedBy: [] })
              .insert("after", "flaggedBy[-1]", [userId])
              .inc({ flagCount: 1 });

            if (shouldAutoHide) {
              p = p.set({ isHidden: true, status: "hidden" });
            }
            return p;
          };

          await this.sanityPatch(id, patchOps);

          ctx.emit("fan-post.flagged", {
            postId: id,
            flagCount: newFlagCount,
            flaggedBy: userId,
            autoHidden: shouldAutoHide,
          });

          return {
            success: true,
            message: shouldAutoHide
              ? "Post flagged and automatically hidden due to multiple reports"
              : "Post flagged. Thank you for your report.",
          };
        } catch (error) {
          if (error.code === 404 || error.code === 400) throw error;
          this.logger.error("Failed to flag post:", error);
          throw new MoleculerClientError("Failed to flag post", 500, "FLAG_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: TOGGLE PIN
    // ═══════════════════════════════════════════════

    pin: {
      rest: "POST /:id/pin",
      auth: "admin",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const { id } = ctx.params;

        try {
          const post = await this.sanityGetById(id);

          if (!post || post._type !== "fanPost" || post.status === "deleted") {
            throw new MoleculerClientError("Post not found", 404, "NOT_FOUND");
          }

          const newPinned = !post.isPinned;
          await this.sanityPatch(id, (patch) => patch.set({ isPinned: newPinned }));

          return {
            success: true,
            message: newPinned ? "Post pinned" : "Post unpinned",
            isPinned: newPinned,
          };
        } catch (error) {
          if (error.code === 404) throw error;
          this.logger.error("Failed to toggle pin:", error);
          throw new MoleculerClientError("Failed to toggle pin", 500, "PIN_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: TOGGLE HIDE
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
          const post = await this.sanityGetById(id);

          if (!post || post._type !== "fanPost" || post.status === "deleted") {
            throw new MoleculerClientError("Post not found", 404, "NOT_FOUND");
          }

          const newHidden = !post.isHidden;
          await this.sanityPatch(id, (patch) =>
            patch.set({
              isHidden: newHidden,
              status: newHidden ? "hidden" : "active",
            })
          );

          return {
            success: true,
            message: newHidden ? "Post hidden" : "Post visible",
            isHidden: newHidden,
          };
        } catch (error) {
          if (error.code === 404) throw error;
          this.logger.error("Failed to toggle hide:", error);
          throw new MoleculerClientError("Failed to toggle hide", 500, "HIDE_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: LIST FLAGGED POSTS
    // ═══════════════════════════════════════════════

    listFlagged: {
      rest: "GET /flagged",
      auth: "admin",
      params: {
        page: { type: "number", integer: true, min: 1, default: 1, convert: true },
        pageSize: { type: "number", integer: true, min: 1, max: 100, default: 20, convert: true },
      },
      async handler(ctx) {
        const { page, pageSize } = ctx.params;

        try {
          const result = await this.sanityPaginate(
            `_type == "fanPost" && flagCount > 0 && status != "deleted"`,
            "flagCount desc, _createdAt desc",
            page,
            pageSize
          );

          return { success: true, ...result };
        } catch (error) {
          this.logger.error("Failed to list flagged posts:", error);
          throw new MoleculerClientError("Failed to fetch flagged posts", 500, "FETCH_FAILED");
        }
      },
    },
  },

  started() {
    this.logger.info("Fan wall posts service started");
  },
};
