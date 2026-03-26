export default {
  name: "comment",
  title: "Comment",
  type: "document",
  fields: [
    { name: "content", title: "Content", type: "text", validation: (Rule) => Rule.required().max(300) },
    { name: "authorId", title: "Author ID", type: "string", validation: (Rule) => Rule.required() },
    { name: "authorName", title: "Author Name", type: "string", validation: (Rule) => Rule.required() },
    {
      name: "entityType",
      title: "Entity Type",
      type: "string",
      options: { list: ["fan_post", "community_project"] },
      validation: (Rule) => Rule.required(),
    },
    { name: "entityId", title: "Entity ID", type: "string", validation: (Rule) => Rule.required() },
    { name: "parentCommentId", title: "Parent Comment ID", type: "string" },
    { name: "likes", title: "Likes", type: "array", of: [{ type: "string" }] },
    { name: "likesCount", title: "Likes Count", type: "number", initialValue: 0 },
    { name: "isHidden", title: "Is Hidden", type: "boolean", initialValue: false },
    {
      name: "status",
      title: "Status",
      type: "string",
      options: { list: ["active", "hidden", "deleted"] },
      initialValue: "active",
    },
  ],
};
