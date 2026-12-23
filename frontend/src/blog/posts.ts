export interface BlogPostMeta {
  slug: string;
  title: string;
  summary: string;
  date: string;
  topic: string;
}

export const BLOG_POSTS: BlogPostMeta[] = [
  {
    slug: "ace",
    title: "How ACE works",
    summary:
      "How Peekorobo turns alliance scores into a team rating, and how that rating becomes a match prediction.",
    date: "December 22, 2026",
    topic: "Model",
  },
];

export function blogBySlug(slug: string | undefined): BlogPostMeta | undefined {
  return BLOG_POSTS.find((post) => post.slug === slug);
}
