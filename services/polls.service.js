// services/polls.service.js - BUFC Backend
// Poll CRUD, voting, results (stored in Sanity)
"use strict";

const { MoleculerClientError } = require("moleculer").Errors;
const SanityMixin = require("../mixins/sanity.mixin");

module.exports = {
  name: "polls",

  mixins: [SanityMixin("poll")],

  actions: {
    // ═══════════════════════════════════════════════
    // PUBLIC: LIST POLLS
    // ═══════════════════════════════════════════════

    list: {
      rest: "GET /",
      params: {
        page: { type: "number", integer: true, min: 1, default: 1, convert: true },
        pageSize: { type: "number", integer: true, min: 1, max: 100, default: 20, convert: true },
        status: { type: "enum", values: ["active", "closed"], optional: true },
      },
      async handler(ctx) {
        const { page, pageSize, status } = ctx.params;

        try {
          let filter = `_type == "poll" && status != "draft"`;
          if (status) {
            filter = `_type == "poll" && status == "${status}"`;
          }

          const result = await this.sanityPaginate(
            filter,
            "_createdAt desc",
            page,
            pageSize
          );

          return { success: true, ...result };
        } catch (error) {
          this.logger.error("Failed to list polls:", error);
          throw new MoleculerClientError("Failed to fetch polls", 500, "FETCH_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // PUBLIC: GET SINGLE POLL
    // ═══════════════════════════════════════════════

    get: {
      rest: "GET /:id",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const { id } = ctx.params;

        try {
          const poll = await this.sanityGetById(id);

          if (!poll || poll._type !== "poll") {
            throw new MoleculerClientError("Poll not found", 404, "NOT_FOUND");
          }

          // Hide vote counts if poll is active and showResultsBeforeEnd is false
          const isAdmin = ctx.meta.user && ctx.meta.user.role === "admin";
          if (poll.status === "active" && !poll.showResultsBeforeEnd && !isAdmin) {
            poll.options = poll.options.map((opt) => ({
              key: opt.key,
              text: opt.text,
            }));
            delete poll.totalVotes;
          }

          return { success: true, data: poll };
        } catch (error) {
          if (error.code === 404) throw error;
          this.logger.error("Failed to get poll:", error);
          throw new MoleculerClientError("Failed to fetch poll", 500, "FETCH_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: CREATE POLL
    // ═══════════════════════════════════════════════

    create: {
      rest: "POST /",
      auth: "admin",
      params: {
        question: { type: "string", min: 5, max: 500, trim: true },
        options: {
          type: "array",
          items: { type: "string", min: 1, trim: true },
          min: 2,
          max: 10,
        },
        type: { type: "enum", values: ["single_choice", "multiple_choice"], default: "single_choice" },
        expiresAt: { type: "string", optional: true },
        showResultsBeforeEnd: { type: "boolean", default: false, convert: true },
        status: { type: "enum", values: ["draft", "active"], default: "active" },
      },
      async handler(ctx) {
        const { question, options, type, expiresAt, showResultsBeforeEnd, status } = ctx.params;
        const user = ctx.meta.user;

        try {
          const pollOptions = options.map((text, index) => ({
            _key: `option_${index}`,
            key: `option_${index}`,
            text,
            voteCount: 0,
          }));

          const poll = await this.sanityCreate({
            question,
            options: pollOptions,
            type,
            createdBy: user.id,
            expiresAt: expiresAt || null,
            showResultsBeforeEnd,
            totalVotes: 0,
            status,
          });

          this.logger.info(`New poll created: "${question}" by admin ${user.id}`);

          if (status === "active") {
            ctx.emit("poll.created", {
              pollId: poll._id,
              question,
            });
          }

          return { success: true, message: "Poll created", data: poll };
        } catch (error) {
          this.logger.error("Failed to create poll:", error);
          throw new MoleculerClientError("Failed to create poll", 500, "CREATE_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: UPDATE POLL
    // ═══════════════════════════════════════════════

    update: {
      rest: "PATCH /:id",
      auth: "admin",
      params: {
        id: { type: "string" },
        question: { type: "string", min: 5, max: 500, trim: true, optional: true },
        expiresAt: { type: "string", optional: true, nullable: true },
        showResultsBeforeEnd: { type: "boolean", optional: true, convert: true },
        status: { type: "enum", values: ["draft", "active"], optional: true },
      },
      async handler(ctx) {
        const { id, question, expiresAt, showResultsBeforeEnd, status } = ctx.params;

        try {
          const poll = await this.sanityGetById(id);

          if (!poll || poll._type !== "poll") {
            throw new MoleculerClientError("Poll not found", 404, "NOT_FOUND");
          }

          if (poll.status === "closed") {
            throw new MoleculerClientError("Cannot update a closed poll", 400, "POLL_CLOSED");
          }

          const updates = {};
          if (question !== undefined) updates.question = question;
          if (expiresAt !== undefined) updates.expiresAt = expiresAt;
          if (showResultsBeforeEnd !== undefined) updates.showResultsBeforeEnd = showResultsBeforeEnd;
          if (status !== undefined) {
            updates.status = status;
            if (status === "active" && poll.status === "draft") {
              ctx.emit("poll.created", { pollId: id, question: question || poll.question });
            }
          }

          const updated = await this.sanityPatch(id, (patch) => patch.set(updates));

          return { success: true, message: "Poll updated", data: updated };
        } catch (error) {
          if (error.code === 404 || error.code === 400) throw error;
          this.logger.error("Failed to update poll:", error);
          throw new MoleculerClientError("Failed to update poll", 500, "UPDATE_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: CLOSE POLL
    // ═══════════════════════════════════════════════

    close: {
      rest: "POST /:id/close",
      auth: "admin",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const { id } = ctx.params;

        try {
          const poll = await this.sanityGetById(id);

          if (!poll || poll._type !== "poll") {
            throw new MoleculerClientError("Poll not found", 404, "NOT_FOUND");
          }

          if (poll.status === "closed") {
            return { success: true, message: "Poll already closed", data: poll };
          }

          await this.sanityPatch(id, (patch) => patch.set({ status: "closed" }));

          ctx.emit("poll.closed", {
            pollId: id,
            question: poll.question,
            totalVotes: poll.totalVotes,
          });

          return { success: true, message: "Poll closed" };
        } catch (error) {
          if (error.code === 404) throw error;
          this.logger.error("Failed to close poll:", error);
          throw new MoleculerClientError("Failed to close poll", 500, "CLOSE_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: DELETE POLL (soft)
    // ═══════════════════════════════════════════════

    delete: {
      rest: "DELETE /:id",
      auth: "admin",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const { id } = ctx.params;

        try {
          const poll = await this.sanityGetById(id);

          if (!poll || poll._type !== "poll") {
            throw new MoleculerClientError("Poll not found", 404, "NOT_FOUND");
          }

          await this.sanityDelete(id);

          return { success: true, message: "Poll deleted" };
        } catch (error) {
          if (error.code === 404) throw error;
          this.logger.error("Failed to delete poll:", error);
          throw new MoleculerClientError("Failed to delete poll", 500, "DELETE_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // AUTHENTICATED: VOTE
    // ═══════════════════════════════════════════════

    vote: {
      rest: "POST /:id/vote",
      auth: "required",
      params: {
        id: { type: "string" },
        selectedOptions: { type: "array", items: { type: "string" }, min: 1 },
      },
      async handler(ctx) {
        const { id, selectedOptions } = ctx.params;
        const userId = ctx.meta.user.id;

        try {
          const poll = await this.sanityGetById(id);

          if (!poll || poll._type !== "poll") {
            throw new MoleculerClientError("Poll not found", 404, "NOT_FOUND");
          }

          if (poll.status !== "active") {
            throw new MoleculerClientError("This poll is not accepting votes", 400, "POLL_NOT_ACTIVE");
          }

          // Check expiry
          if (poll.expiresAt && new Date(poll.expiresAt) < new Date()) {
            throw new MoleculerClientError("This poll has expired", 400, "POLL_EXPIRED");
          }

          // Check single_choice limit
          if (poll.type === "single_choice" && selectedOptions.length > 1) {
            throw new MoleculerClientError("This poll only allows a single choice", 400, "SINGLE_CHOICE_ONLY");
          }

          // Validate option keys exist
          const validKeys = poll.options.map((o) => o.key);
          for (const key of selectedOptions) {
            if (!validKeys.includes(key)) {
              throw new MoleculerClientError(`Invalid option: ${key}`, 400, "INVALID_OPTION");
            }
          }

          // Check if user already voted
          const existingVote = await this.sanityQuery(
            `*[_type == "pollVote" && pollId == $pollId && userId == $userId][0]`,
            { pollId: id, userId }
          );

          if (existingVote) {
            throw new MoleculerClientError("You have already voted in this poll", 400, "ALREADY_VOTED");
          }

          // Atomic: create vote + increment counters
          const tx = this.sanityTransaction();

          tx.create({
            _type: "pollVote",
            pollId: id,
            userId,
            selectedOptions,
            votedAt: new Date().toISOString(),
          });

          // Increment voteCount for each selected option
          // Sanity transactions patch by ID, so we update the poll's totalVotes
          // and each option's voteCount
          const updatedOptions = poll.options.map((opt) => ({
            ...opt,
            voteCount: selectedOptions.includes(opt.key)
              ? (opt.voteCount || 0) + 1
              : opt.voteCount || 0,
          }));

          tx.patch(id, (patch) =>
            patch.set({ options: updatedOptions }).inc({ totalVotes: 1 })
          );

          await tx.commit();

          return { success: true, message: "Vote recorded", selectedOptions };
        } catch (error) {
          if (error.code === 404 || error.code === 400) throw error;
          this.logger.error("Failed to record vote:", error);
          throw new MoleculerClientError("Failed to record vote", 500, "VOTE_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // PUBLIC: GET RESULTS
    // ═══════════════════════════════════════════════

    results: {
      rest: "GET /:id/results",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const { id } = ctx.params;

        try {
          const poll = await this.sanityGetById(id);

          if (!poll || poll._type !== "poll") {
            throw new MoleculerClientError("Poll not found", 404, "NOT_FOUND");
          }

          const isAdmin = ctx.meta.user && ctx.meta.user.role === "admin";
          const isExpired = poll.expiresAt && new Date(poll.expiresAt) < new Date();
          const canViewResults =
            poll.status === "closed" ||
            isExpired ||
            poll.showResultsBeforeEnd ||
            isAdmin;

          if (!canViewResults) {
            throw new MoleculerClientError(
              "Results are not available until the poll ends",
              403,
              "RESULTS_NOT_AVAILABLE"
            );
          }

          return {
            success: true,
            data: {
              _id: poll._id,
              question: poll.question,
              options: poll.options,
              totalVotes: poll.totalVotes,
              status: poll.status,
              expiresAt: poll.expiresAt,
            },
          };
        } catch (error) {
          if (error.code === 404 || error.code === 403) throw error;
          this.logger.error("Failed to get poll results:", error);
          throw new MoleculerClientError("Failed to fetch results", 500, "FETCH_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // AUTHENTICATED: GET MY VOTE
    // ═══════════════════════════════════════════════

    myVote: {
      rest: "GET /:id/my-vote",
      auth: "required",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const { id } = ctx.params;
        const userId = ctx.meta.user.id;

        try {
          const vote = await this.sanityQuery(
            `*[_type == "pollVote" && pollId == $pollId && userId == $userId][0]`,
            { pollId: id, userId }
          );

          return {
            success: true,
            data: vote ? { selectedOptions: vote.selectedOptions, votedAt: vote.votedAt } : null,
          };
        } catch (error) {
          this.logger.error("Failed to get user vote:", error);
          throw new MoleculerClientError("Failed to fetch vote", 500, "FETCH_FAILED");
        }
      },
    },
  },

  started() {
    this.logger.info("Polls service started");
  },
};
