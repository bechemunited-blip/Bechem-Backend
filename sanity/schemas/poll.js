export default {
  name: "poll",
  title: "Poll",
  type: "document",
  fields: [
    { name: "question", title: "Question", type: "string", validation: (Rule) => Rule.required().max(500) },
    {
      name: "options",
      title: "Options",
      type: "array",
      of: [
        {
          type: "object",
          fields: [
            { name: "key", title: "Key", type: "string" },
            { name: "text", title: "Text", type: "string" },
            { name: "voteCount", title: "Vote Count", type: "number", initialValue: 0 },
          ],
        },
      ],
      validation: (Rule) => Rule.required().min(2).max(10),
    },
    {
      name: "type",
      title: "Type",
      type: "string",
      options: { list: ["single_choice", "multiple_choice"] },
      initialValue: "single_choice",
    },
    { name: "createdBy", title: "Created By", type: "string", validation: (Rule) => Rule.required() },
    { name: "expiresAt", title: "Expires At", type: "datetime" },
    { name: "showResultsBeforeEnd", title: "Show Results Before End", type: "boolean", initialValue: false },
    { name: "totalVotes", title: "Total Votes", type: "number", initialValue: 0 },
    {
      name: "status",
      title: "Status",
      type: "string",
      options: { list: ["draft", "active", "closed"] },
      initialValue: "draft",
    },
  ],
};
