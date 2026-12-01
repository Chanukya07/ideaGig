import { expect, test, type Page } from "@playwright/test";

const FIRST_TITLE = "Commit Message Coach for Student Repos";

// The native radios are visually hidden; people click the card-like label.
async function choose(page: Page, name: RegExp | string) {
  const radio = page.getByRole("radio", { name });
  await page.locator("label").filter({ has: radio }).click();
  await expect(radio).toBeChecked();
}

// Next.js renders its own empty role="alert" route announcer, so target ours by text.
function alertWith(page: Page, text: string) {
  return page.getByRole("alert").filter({ hasText: text });
}

async function fillForm(page: Page, skills: string[] = ["Python", "SQL"]) {
  await page.goto("/");
  for (const skill of skills) {
    await page.getByRole("button", { name: skill, exact: true }).click();
  }
  await choose(page, /A weekend/);
  await choose(page, "Tools");
}

async function generate(page: Page) {
  await fillForm(page);
  await page.getByRole("button", { name: "Generate ideas" }).click();
  await page.waitForURL("**/results");
  await expect(page.getByRole("article")).toHaveCount(3);
}

test("generates three ideas and keeps them across a reload", async ({ page }) => {
  await fillForm(page);
  await page.getByLabel("Something else?").fill("Rust");
  await page.getByLabel("Something else?").press("Enter");
  await expect(page.getByRole("button", { name: "Remove Rust" })).toBeVisible();
  await expect(page.getByText("3 of 10 selected.")).toBeVisible();

  await page.getByRole("button", { name: "Generate ideas" }).click();

  await page.waitForURL("**/results");
  expect(new URL(page.url()).search).toBe(""); // nothing travels in the URL
  const cards = page.getByRole("article");
  await expect(cards).toHaveCount(3);
  await expect(cards.first().getByRole("heading", { name: FIRST_TITLE })).toBeVisible();
  await expect(cards.first()).toContainText("12 hours");

  await page.reload();
  await expect(page.getByRole("article")).toHaveCount(3);
});

test("expands and collapses milestones", async ({ page }) => {
  await generate(page);
  const card = page.getByRole("article").first();
  const toggle = card.getByRole("button", { name: /Milestones/ });

  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(card.getByText("Parse commits")).toBeVisible();

  await toggle.click();
  await expect(card.getByText("Parse commits")).toBeHidden();
});

test("regenerates one card in place for each mode", async ({ page }) => {
  await generate(page);
  const card = page.getByRole("article").first();

  await card.getByRole("button", { name: "Make harder" }).click();
  await expect(card.getByRole("heading", { name: "Commit Coach with a Fine-Tuned Reviewer" })).toBeVisible();
  await expect(card.getByText("Hard", { exact: true })).toBeVisible();

  await card.getByRole("button", { name: "Make easier" }).click();
  await expect(card.getByRole("heading", { name: "Commit Message Linter" })).toBeVisible();

  await card.getByRole("button", { name: "Swap stack" }).click();
  await expect(card.getByRole("heading", { name: "Commit Message Coach in Go" })).toBeVisible();

  await expect(page.getByRole("article")).toHaveCount(3);
  await expect(page.getByRole("heading", { name: "Lecture Notes Search with SQL Full-Text" })).toBeVisible();
});

test("saves, deletes, and restores an idea; lists are private per browser", async ({
  page,
  browser,
}) => {
  await generate(page);
  const card = page.getByRole("article").first();
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(card.getByRole("button", { name: "Saved", exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Saved" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Saved ideas" })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: FIRST_TITLE })).toBeVisible();

  // A second browser (separate storage) has its own, empty list.
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await otherPage.goto("/saved");
  await expect(otherPage.getByText(/Nothing saved yet/)).toBeVisible();
  await other.close();

  await page.getByRole("button", { name: `Delete ${FIRST_TITLE}` }).click();
  await expect(page.getByText(/Nothing saved yet/)).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("article")).toHaveCount(1);

  await page.reload();
  await expect(page.getByRole("article")).toHaveCount(1);
});

test("shows the server's message and keeps the form when generation fails", async ({ page }) => {
  await fillForm(page, ["Python"]);
  await page.getByLabel("Something else?").fill("FailTwice");
  await page.getByRole("button", { name: "Add skill" }).click();

  await page.getByRole("button", { name: "Generate ideas" }).click();

  await expect(alertWith(page, "unusable answer twice")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("button", { name: "Python", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("button", { name: "Remove FailTwice" })).toBeVisible();
});

test("asks for a skill before calling the API", async ({ page }) => {
  let apiCalls = 0;
  page.on("request", (request) => {
    if (request.url().includes("/api/ideas/")) apiCalls += 1;
  });
  await page.goto("/");

  await page.getByRole("button", { name: "Generate ideas" }).click();

  await expect(alertWith(page, "Pick at least one skill")).toBeVisible();
  expect(apiCalls).toBe(0);
});

test("results page without ideas points back to the form", async ({ page }) => {
  await page.goto("/results");
  await expect(page.getByRole("heading", { name: "No ideas here yet" })).toBeVisible();
  await page.getByRole("link", { name: "Start with your skills" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("unknown pages show the not-found page", async ({ page }) => {
  const response = await page.goto("/no-such-page");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "That page doesn’t exist" })).toBeVisible();
});

test("skill chips and radios work from the keyboard", async ({ page, isMobile }) => {
  test.skip(isMobile, "Keyboard navigation is checked on desktop only.");
  await page.goto("/");
  const python = page.getByRole("button", { name: "Python", exact: true });

  await python.focus();
  await page.keyboard.press("Space");
  await expect(python).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Enter");
  await expect(python).toHaveAttribute("aria-pressed", "false");

  const twoWeeks = page.getByRole("radio", { name: /Two weeks/ });
  await expect(twoWeeks).toBeChecked(); // the default
  await twoWeeks.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: /One month/ })).toBeChecked();
  await expect(twoWeeks).not.toBeChecked();
});
