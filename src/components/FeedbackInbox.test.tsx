import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "../lib/api";
import type { FeedbackItem } from "../types";
import { FeedbackInbox } from "./FeedbackInbox";

vi.mock("../lib/api", () => ({ apiFetch: vi.fn() }));

const item: FeedbackItem = {
  id: "fb-1",
  message: "The timer is great.\nCould it ring louder?",
  category: "IDEA",
  status: "NEW",
  appVersion: "1.5.0",
  platform: "ios",
  osVersion: "26.1",
  deviceModel: "iPhone 17 Pro",
  createdAt: "2026-12-01T15:00:00.000Z",
  readAt: null,
  user: { uid: "u1", email: "cook@example.com", username: "cook", firstName: "Sam", lastName: "Lee" },
};

const api = vi.mocked(apiFetch);

beforeEach(() => {
  api.mockReset();
  api.mockImplementation(async (path: string, options?: RequestInit) => {
    if (path === "/admin/feedback/summary") return { counts: { NEW: 1, READ: 0, ARCHIVED: 0 } };
    if (path.startsWith("/admin/feedback?")) return { feedback: [item], nextCursor: null };
    if (options?.method === "PATCH") {
      const { status } = JSON.parse(String(options.body));
      return { feedback: { ...item, status, readAt: status === "NEW" ? null : "2026-12-01T16:00:00.000Z" } };
    }
    throw new Error(`Unexpected ${path}`);
  });
});

describe("FeedbackInbox", () => {
  it("lists new feedback with the sender and a preview", async () => {
    render(<FeedbackInbox />);
    expect(await screen.findByText("Sam Lee")).toBeInTheDocument();
    expect(screen.getByText("1 new")).toBeInTheDocument();
    expect(api).toHaveBeenCalledWith("/admin/feedback?status=NEW");
  });

  it("opens a message, marks it read, and offers an email reply", async () => {
    render(<FeedbackInbox />);
    fireEvent.click(await screen.findByText("Sam Lee"));

    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/admin/feedback/fb-1", {
        method: "PATCH",
        body: JSON.stringify({ status: "READ" }),
      })
    );
    expect(screen.getByText("cook@example.com")).toBeInTheDocument();
    expect(screen.getByText("iPhone 17 Pro · iOS 26.1")).toBeInTheDocument();
    const reply = screen.getByText("Reply by email").closest("a")!;
    expect(reply.getAttribute("href")).toMatch(/^mailto:cook@example\.com\?subject=/);
  });

  it("archives a message", async () => {
    render(<FeedbackInbox />);
    fireEvent.click(await screen.findByText("Sam Lee"));
    fireEvent.click(await screen.findByText("Archive"));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/admin/feedback/fb-1", {
        method: "PATCH",
        body: JSON.stringify({ status: "ARCHIVED" }),
      })
    );
  });

  it("switches to the archived list", async () => {
    render(<FeedbackInbox />);
    await screen.findByText("Sam Lee");
    fireEvent.click(screen.getByRole("tab", { name: /Archived/ }));
    await waitFor(() => expect(api).toHaveBeenCalledWith("/admin/feedback?status=ARCHIVED"));
  });
});
