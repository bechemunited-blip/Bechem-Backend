export default {
  name: "eventRsvp",
  title: "Event RSVP",
  type: "document",
  fields: [
    { name: "eventId", title: "Event ID", type: "string", validation: (Rule) => Rule.required() },
    { name: "userId", title: "User ID", type: "string", validation: (Rule) => Rule.required() },
    {
      name: "status",
      title: "Status",
      type: "string",
      options: { list: ["attending", "not_attending", "maybe", "waitlist"] },
      validation: (Rule) => Rule.required(),
    },
    { name: "respondedAt", title: "Responded At", type: "datetime" },
  ],
};
