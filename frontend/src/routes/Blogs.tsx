import { useEffect } from "react";
import { Badge, Button, Card, Group, Stack, Text, Title } from "@mantine/core";
import { IconArrowLeft } from "@tabler/icons-react";
import { Link, useParams } from "react-router-dom";
import { BLOG_POSTS, blogBySlug } from "../blog/posts";
import { AceBlog } from "./AceBlog";
import { NotFound } from "./NotFound";

export function Blogs() {
  useEffect(() => {
    document.title = "Blogs - Peekorobo";
  }, []);

  return (
    <Stack gap="lg" py="md" className="blog-page">
      <Stack gap={6}>
        <Title order={1}>Blogs</Title>
        <Text c="dimmed">
          Notes on the model, the data, and how Peekorobo turns match results into ratings.
        </Text>
      </Stack>
      <Stack gap="md">
        {BLOG_POSTS.map((post) => (
          <Card
            key={post.slug}
            withBorder
            padding="lg"
            radius="lg"
            component={Link}
            to={`/blogs/${post.slug}`}
            className="blog-card"
          >
            <Group gap="xs" mb={8}>
              <Badge variant="light" color="peeko" radius="sm">
                {post.topic}
              </Badge>
              <Text size="sm" c="dimmed">
                {post.date}
              </Text>
            </Group>
            <Title order={2} fz={26}>
              {post.title}
            </Title>
            <Text c="dimmed" mt={6}>
              {post.summary}
            </Text>
          </Card>
        ))}
      </Stack>
    </Stack>
  );
}

export function BlogPost() {
  const { slug } = useParams();
  const post = blogBySlug(slug);

  useEffect(() => {
    document.title = post ? `${post.title} - Peekorobo` : "Blog - Peekorobo";
  }, [post]);

  if (!post) return <NotFound />;

  return (
    <Stack gap="md" py="md" className="blog-page">
      <Button
        component={Link}
        to="/blogs"
        variant="default"
        radius="xl"
        leftSection={<IconArrowLeft size={16} />}
        className="blog-back"
      >
        All blogs
      </Button>
      {post.slug === "ace" ? <AceBlog post={post} /> : <NotFound />}
    </Stack>
  );
}
