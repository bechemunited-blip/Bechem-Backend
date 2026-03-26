export default {
  name: "pollVote",
  title: "Poll Vote",
  type: "document",
  fields: [
    { name: "pollId", title: "Poll ID", type: "string", validation: (Rule) => Rule.required() },
    { name: "userId", title: "User ID", type: "string", validation: (Rule) => Rule.required() },
    {
      name: "selectedOptions",
      title: "Selected Options",
      type: "array",
      of: [{ type: "string" }],
      validation: (Rule) => Rule.required().min(1),
    },
    { name: "votedAt", title: "Voted At", type: "datetime" },
  ],
};
