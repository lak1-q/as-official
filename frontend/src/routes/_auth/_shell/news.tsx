import { createFileRoute } from "@tanstack/react-router";
import { NewsFeed } from "@/components/news-feed";

export const Route = createFileRoute("/_auth/_shell/news")({ component: NewsFeed });
