// services/community-events.service.js - BUFC Backend
// Community events: CRUD, RSVP, waitlist (stored in Sanity)
"use strict";

const { MoleculerClientError } = require("moleculer").Errors;
const SanityMixin = require("../mixins/sanity.mixin");

module.exports = {
  name: "community-events",

  mixins: [SanityMixin("communityEvent")],

  actions: {
    // ═══════════════════════════════════════════════
    // PUBLIC: LIST EVENTS
    // ═══════════════════════════════════════════════

    list: {
      rest: "GET /",
      params: {
        page: { type: "number", integer: true, min: 1, default: 1, convert: true },
        pageSize: { type: "number", integer: true, min: 1, max: 100, default: 20, convert: true },
        status: { type: "enum", values: ["upcoming", "ongoing", "completed", "cancelled"], optional: true },
      },
      async handler(ctx) {
        const { page, pageSize, status } = ctx.params;

        try {
          let filter = `_type == "communityEvent" && status in ["upcoming", "ongoing"]`;
          if (status) {
            filter = `_type == "communityEvent" && status == "${status}"`;
          }

          const result = await this.sanityPaginate(
            filter,
            "eventDate asc",
            page,
            pageSize
          );

          return { success: true, ...result };
        } catch (error) {
          this.logger.error("Failed to list events:", error);
          throw new MoleculerClientError("Failed to fetch events", 500, "FETCH_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // PUBLIC: GET SINGLE EVENT
    // ═══════════════════════════════════════════════

    get: {
      rest: "GET /:id",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const { id } = ctx.params;

        try {
          const event = await this.sanityGetById(id);

          if (!event || event._type !== "communityEvent") {
            throw new MoleculerClientError("Event not found", 404, "NOT_FOUND");
          }

          return { success: true, data: event };
        } catch (error) {
          if (error.code === 404) throw error;
          this.logger.error("Failed to get event:", error);
          throw new MoleculerClientError("Failed to fetch event", 500, "FETCH_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: CREATE EVENT
    // ═══════════════════════════════════════════════

    create: {
      rest: "POST /",
      auth: "admin",
      params: {
        title: { type: "string", min: 3, max: 200, trim: true },
        description: { type: "string", min: 10, max: 5000, trim: true },
        location: { type: "string", optional: true, trim: true },
        eventDate: { type: "string" },
        endDate: { type: "string", optional: true },
        capacity: { type: "number", integer: true, min: 1, optional: true, convert: true },
        imageUrl: { type: "url", optional: true },
        rsvpDeadline: { type: "string", optional: true },
        waitlistEnabled: { type: "boolean", default: false, convert: true },
      },
      async handler(ctx) {
        const {
          title, description, location, eventDate, endDate,
          capacity, imageUrl, rsvpDeadline, waitlistEnabled,
        } = ctx.params;
        const user = ctx.meta.user;

        try {
          const event = await this.sanityCreate({
            title,
            description,
            location: location || null,
            eventDate,
            endDate: endDate || null,
            capacity: capacity || null,
            imageUrl: imageUrl || null,
            createdBy: user.id,
            rsvpDeadline: rsvpDeadline || null,
            status: "upcoming",
            waitlistEnabled,
            attendeeCount: 0,
            waitlistCount: 0,
          });

          this.logger.info(`New event created: "${title}" by admin ${user.id}`);

          ctx.emit("community-event.created", {
            eventId: event._id,
            title,
            eventDate,
            location,
          });

          return { success: true, message: "Event created", data: event };
        } catch (error) {
          this.logger.error("Failed to create event:", error);
          throw new MoleculerClientError("Failed to create event", 500, "CREATE_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: UPDATE EVENT
    // ═══════════════════════════════════════════════

    update: {
      rest: "PATCH /:id",
      auth: "admin",
      params: {
        id: { type: "string" },
        title: { type: "string", min: 3, max: 200, trim: true, optional: true },
        description: { type: "string", min: 10, max: 5000, trim: true, optional: true },
        location: { type: "string", optional: true, trim: true },
        eventDate: { type: "string", optional: true },
        endDate: { type: "string", optional: true, nullable: true },
        capacity: { type: "number", integer: true, min: 1, optional: true, convert: true },
        imageUrl: { type: "url", optional: true, nullable: true },
        rsvpDeadline: { type: "string", optional: true, nullable: true },
        waitlistEnabled: { type: "boolean", optional: true, convert: true },
        status: { type: "enum", values: ["upcoming", "ongoing", "completed"], optional: true },
      },
      async handler(ctx) {
        const { id, ...fields } = ctx.params;

        try {
          const event = await this.sanityGetById(id);

          if (!event || event._type !== "communityEvent") {
            throw new MoleculerClientError("Event not found", 404, "NOT_FOUND");
          }

          if (event.status === "cancelled") {
            throw new MoleculerClientError("Cannot update a cancelled event", 400, "EVENT_CANCELLED");
          }

          // Only include defined fields
          const updates = {};
          for (const [key, val] of Object.entries(fields)) {
            if (val !== undefined) updates[key] = val;
          }

          const updated = await this.sanityPatch(id, (patch) => patch.set(updates));

          return { success: true, message: "Event updated", data: updated };
        } catch (error) {
          if (error.code === 404 || error.code === 400) throw error;
          this.logger.error("Failed to update event:", error);
          throw new MoleculerClientError("Failed to update event", 500, "UPDATE_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: CANCEL EVENT
    // ═══════════════════════════════════════════════

    cancel: {
      rest: "POST /:id/cancel",
      auth: "admin",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const { id } = ctx.params;

        try {
          const event = await this.sanityGetById(id);

          if (!event || event._type !== "communityEvent") {
            throw new MoleculerClientError("Event not found", 404, "NOT_FOUND");
          }

          if (event.status === "cancelled") {
            return { success: true, message: "Event already cancelled" };
          }

          await this.sanityPatch(id, (patch) => patch.set({ status: "cancelled" }));

          ctx.emit("community-event.cancelled", {
            eventId: id,
            title: event.title,
          });

          return { success: true, message: "Event cancelled" };
        } catch (error) {
          if (error.code === 404) throw error;
          this.logger.error("Failed to cancel event:", error);
          throw new MoleculerClientError("Failed to cancel event", 500, "CANCEL_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: DELETE EVENT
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
          const event = await this.sanityGetById(id);

          if (!event || event._type !== "communityEvent") {
            throw new MoleculerClientError("Event not found", 404, "NOT_FOUND");
          }

          await this.sanityDelete(id);

          return { success: true, message: "Event deleted" };
        } catch (error) {
          if (error.code === 404) throw error;
          this.logger.error("Failed to delete event:", error);
          throw new MoleculerClientError("Failed to delete event", 500, "DELETE_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // AUTHENTICATED: RSVP
    // ═══════════════════════════════════════════════

    rsvp: {
      rest: "POST /:id/rsvp",
      auth: "required",
      params: {
        id: { type: "string" },
        status: { type: "enum", values: ["attending", "not_attending", "maybe"] },
      },
      async handler(ctx) {
        const { id, status } = ctx.params;
        const userId = ctx.meta.user.id;

        try {
          const event = await this.sanityGetById(id);

          if (!event || event._type !== "communityEvent") {
            throw new MoleculerClientError("Event not found", 404, "NOT_FOUND");
          }

          if (event.status === "cancelled") {
            throw new MoleculerClientError("Cannot RSVP to a cancelled event", 400, "EVENT_CANCELLED");
          }

          if (event.status === "completed") {
            throw new MoleculerClientError("This event has already ended", 400, "EVENT_COMPLETED");
          }

          // Check RSVP deadline
          if (event.rsvpDeadline && new Date(event.rsvpDeadline) < new Date()) {
            throw new MoleculerClientError("RSVP deadline has passed", 400, "RSVP_DEADLINE_PASSED");
          }

          // Check for existing RSVP
          const existingRsvp = await this.sanityQuery(
            `*[_type == "eventRsvp" && eventId == $eventId && userId == $userId][0]`,
            { eventId: id, userId }
          );

          let rsvpStatus = status;

          // Capacity check for "attending"
          if (status === "attending" && event.capacity) {
            if ((event.attendeeCount || 0) >= event.capacity) {
              if (event.waitlistEnabled) {
                rsvpStatus = "waitlist";
              } else {
                throw new MoleculerClientError("Event is at full capacity", 400, "AT_CAPACITY");
              }
            }
          }

          if (existingRsvp) {
            const oldStatus = existingRsvp.status;

            // Update existing RSVP
            await this.sanityPatch(existingRsvp._id, (patch) =>
              patch.set({ status: rsvpStatus, respondedAt: new Date().toISOString() })
            );

            // Adjust counters
            if (oldStatus === "attending" && rsvpStatus !== "attending") {
              await this.sanityPatch(id, (patch) => patch.dec({ attendeeCount: 1 }));
            } else if (oldStatus === "waitlist" && rsvpStatus !== "waitlist") {
              await this.sanityPatch(id, (patch) => patch.dec({ waitlistCount: 1 }));
            }

            if (rsvpStatus === "attending" && oldStatus !== "attending") {
              await this.sanityPatch(id, (patch) => patch.inc({ attendeeCount: 1 }));
            } else if (rsvpStatus === "waitlist" && oldStatus !== "waitlist") {
              await this.sanityPatch(id, (patch) => patch.inc({ waitlistCount: 1 }));
            }

            return {
              success: true,
              message: rsvpStatus === "waitlist"
                ? "You have been added to the waitlist"
                : `RSVP updated to ${rsvpStatus}`,
              status: rsvpStatus,
            };
          }

          // Create new RSVP (eventRsvp type, not communityEvent)
          const sanityClient = require("../config/sanity");
          await sanityClient.create({
            _type: "eventRsvp",
            eventId: id,
            userId,
            status: rsvpStatus,
            respondedAt: new Date().toISOString(),
          });

          // Increment counters
          if (rsvpStatus === "attending") {
            await this.sanityPatch(id, (patch) => patch.inc({ attendeeCount: 1 }));
          } else if (rsvpStatus === "waitlist") {
            await this.sanityPatch(id, (patch) => patch.inc({ waitlistCount: 1 }));
          }

          return {
            success: true,
            message: rsvpStatus === "waitlist"
              ? "Event is full. You have been added to the waitlist."
              : `RSVP confirmed: ${rsvpStatus}`,
            status: rsvpStatus,
          };
        } catch (error) {
          if (error.code === 404 || error.code === 400) throw error;
          this.logger.error("Failed to process RSVP:", error);
          throw new MoleculerClientError("Failed to process RSVP", 500, "RSVP_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // AUTHENTICATED: CANCEL RSVP
    // ═══════════════════════════════════════════════

    cancelRsvp: {
      rest: "DELETE /:id/rsvp",
      auth: "required",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const { id } = ctx.params;
        const userId = ctx.meta.user.id;

        try {
          const existingRsvp = await this.sanityQuery(
            `*[_type == "eventRsvp" && eventId == $eventId && userId == $userId][0]`,
            { eventId: id, userId }
          );

          if (!existingRsvp) {
            throw new MoleculerClientError("No RSVP found", 404, "NOT_FOUND");
          }

          const oldStatus = existingRsvp.status;

          // Delete RSVP
          const sanityClient = require("../config/sanity");
          await sanityClient.delete(existingRsvp._id);

          // Adjust counters
          if (oldStatus === "attending") {
            await this.sanityPatch(id, (patch) => patch.dec({ attendeeCount: 1 }));

            // Promote from waitlist
            const nextWaitlisted = await this.sanityQuery(
              `*[_type == "eventRsvp" && eventId == $eventId && status == "waitlist"] | order(respondedAt asc) [0]`,
              { eventId: id }
            );

            if (nextWaitlisted) {
              await sanityClient.patch(nextWaitlisted._id).set({ status: "attending" }).commit();
              await this.sanityPatch(id, (patch) =>
                patch.inc({ attendeeCount: 1 }).dec({ waitlistCount: 1 })
              );

              ctx.emit("community-event.rsvp-confirmed", {
                eventId: id,
                userId: nextWaitlisted.userId,
                title: (await this.sanityGetById(id)).title,
              });
            }
          } else if (oldStatus === "waitlist") {
            await this.sanityPatch(id, (patch) => patch.dec({ waitlistCount: 1 }));
          }

          return { success: true, message: "RSVP cancelled" };
        } catch (error) {
          if (error.code === 404) throw error;
          this.logger.error("Failed to cancel RSVP:", error);
          throw new MoleculerClientError("Failed to cancel RSVP", 500, "CANCEL_RSVP_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // AUTHENTICATED: GET MY RSVP
    // ═══════════════════════════════════════════════

    myRsvp: {
      rest: "GET /:id/my-rsvp",
      auth: "required",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const { id } = ctx.params;
        const userId = ctx.meta.user.id;

        try {
          const rsvp = await this.sanityQuery(
            `*[_type == "eventRsvp" && eventId == $eventId && userId == $userId][0]`,
            { eventId: id, userId }
          );

          return {
            success: true,
            data: rsvp ? { status: rsvp.status, respondedAt: rsvp.respondedAt } : null,
          };
        } catch (error) {
          this.logger.error("Failed to get RSVP:", error);
          throw new MoleculerClientError("Failed to fetch RSVP", 500, "FETCH_FAILED");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // PUBLIC: GET ATTENDEES
    // ═══════════════════════════════════════════════

    attendees: {
      rest: "GET /:id/attendees",
      params: {
        id: { type: "string" },
      },
      async handler(ctx) {
        const { id } = ctx.params;
        const isAdmin = ctx.meta.user && ctx.meta.user.role === "admin";

        try {
          const event = await this.sanityGetById(id);

          if (!event || event._type !== "communityEvent") {
            throw new MoleculerClientError("Event not found", 404, "NOT_FOUND");
          }

          if (isAdmin) {
            // Return full list for admins
            const rsvps = await this.sanityQuery(
              `*[_type == "eventRsvp" && eventId == $eventId && status in ["attending", "waitlist"]] | order(respondedAt asc)`,
              { eventId: id }
            );

            return {
              success: true,
              data: {
                attendeeCount: event.attendeeCount || 0,
                waitlistCount: event.waitlistCount || 0,
                rsvps,
              },
            };
          }

          // Public: just counts
          return {
            success: true,
            data: {
              attendeeCount: event.attendeeCount || 0,
              waitlistCount: event.waitlistCount || 0,
            },
          };
        } catch (error) {
          if (error.code === 404) throw error;
          this.logger.error("Failed to get attendees:", error);
          throw new MoleculerClientError("Failed to fetch attendees", 500, "FETCH_FAILED");
        }
      },
    },
  },

  started() {
    this.logger.info("Community events service started");
  },
};
