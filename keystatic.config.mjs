import { config, collection, fields } from "@keystatic/core";

const text = (label, description) => fields.text({ label, description });
const multiline = (label, description) =>
  fields.text({ label, description, multiline: true });

export default config({
  storage: { kind: "local" },
  collections: {
    categories: collection({
      label: "Learn categories",
      slugField: "name",
      path: "content/learn/categories/*",
      format: { data: "json" },
      schema: {
        name: fields.slug({
          name: { label: "Category name", validation: { isRequired: true } },
        }),
        description: fields.text({
          label: "Category description",
          multiline: true,
          validation: { isRequired: true },
        }),
        order: fields.integer({ label: "Display order", defaultValue: 100 }),
      },
    }),
    samples: collection({
      label: "Synthetic resume samples",
      slugField: "title",
      path: "content/learn/samples/*",
      format: { data: "json" },
      schema: {
        title: fields.slug({
          name: { label: "Sample title", validation: { isRequired: true } },
        }),
        status: fields.select({
          label: "Publication status",
          options: [
            { label: "Draft", value: "draft" },
            { label: "Published", value: "published" },
          ],
          defaultValue: "draft",
        }),
        roleLabel: fields.text({
          label: "Role label",
          validation: { isRequired: true },
        }),
        careerStage: text("Career stage", "Example: Mid-level (5-7 years)"),
        draftName: fields.text({
          label: "Draft name in editor",
          validation: { isRequired: true },
        }),
        description: fields.text({
          label: "Summary",
          multiline: true,
          validation: { isRequired: true },
        }),
        provenance: fields.text({
          label: "Provenance",
          description: "Confirm this fixture is synthetic and contains zero user data.",
          validation: { isRequired: true },
        }),
        rights: fields.text({
          label: "Rights / license",
          defaultValue: "Apache-2.0 synthetic fixture",
          validation: { isRequired: true },
        }),
        designJson: multiline(
          "ResumeDesign JSON",
          "JSON object matching packages/domain/types.ts ResumeDesign."
        ),
        childrenJson: multiline(
          "ResumeNode[] JSON",
          "JSON array matching packages/domain/types.ts ResumeNode[]."
        ),
      },
    }),
    articles: collection({
      label: "Learn articles",
      slugField: "title",
      path: "content/learn/articles/*",
      format: { data: "json" },
      schema: {
        title: fields.slug({
          name: { label: "Title", validation: { isRequired: true } },
        }),
        status: fields.select({
          label: "Publication status",
          options: [
            { label: "Draft", value: "draft" },
            { label: "Published", value: "published" },
          ],
          defaultValue: "draft",
        }),
        order: fields.integer({
          label: "Fallback display order",
          defaultValue: 100,
          validation: { isRequired: true, min: 0 },
        }),
        featured: fields.checkbox({
          label: "Featured guide",
          defaultValue: false,
        }),
        readingPathStep: fields.integer({
          label: "Start-here path step (optional)",
          description: "1 to 4 to feature this article in the hub learning path.",
        }),
        category: fields.relationship({
          label: "Category",
          collection: "categories",
        }),
        tags: fields.array(
          text("Tag", "Reusable topic label, not a hashtag."),
          { label: "Tags", itemLabel: (props) => props.value || "Tag" }
        ),
        authorName: fields.text({
          label: "Author name",
          defaultValue: "Imon Kalyan Roy",
          validation: { isRequired: true },
        }),
        authorUrl: fields.text({
          label: "Author URL",
          defaultValue: "https://ikr.one/",
          validation: { isRequired: true },
        }),
        publishedDate: fields.date({
          label: "First published",
          description: "Real original publication date (YYYY-MM-DD).",
        }),
        updatedDate: fields.date({
          label: "Last substantially updated",
          description: "Only bump for substantive content revisions.",
        }),
        description: fields.text({
          label: "Summary",
          multiline: true,
          validation: { isRequired: true },
        }),
        seoTitle: text("SEO title (optional, max 60 chars)"),
        seoDescription: multiline("SEO description (optional, max 155 chars)"),
        coverFile: text(
          "Cover image filename",
          "Relative to public/, e.g. learn-media/my-guide-cover.png."
        ),
        coverAlt: text("Cover alt text"),
        coverCaption: text("Cover caption / credit"),
        sampleSlug: fields.relationship({
          label: "Related synthetic sample (optional)",
          collection: "samples",
        }),
        ctaLabel: text(
          "CTA button label (optional)",
          "Defaults to 'Open example in editor' when a sample is attached."
        ),
        ctaHref: text(
          "CTA URL override (optional)",
          "Internal path or HTTPS URL. Defaults to /resumes/new?sample=<slug>."
        ),
        relatedSlugs: fields.array(
          text("Related article slug"),
          {
            label: "Explicit related guide slugs (optional)",
            itemLabel: (props) => props.value || "Slug",
          }
        ),
        sources: fields.array(
          fields.object({
            title: fields.text({
              label: "Source title",
              validation: { isRequired: true },
            }),
            url: fields.text({
              label: "Source HTTPS URL",
              validation: { isRequired: true },
            }),
            accessedDate: fields.date({ label: "Accessed date" }),
          }),
          {
            label: "Sources and citations",
            itemLabel: (props) => props.fields.title.value || "Source",
          }
        ),
        markdown: multiline(
          "Article body (Markdown)",
          "Use H2/H3 headings, plain ASCII punctuation, links, lists, tables, code, and quotes. Images: ![alt](/learn-media/name.png \"Caption\")."
        ),
      },
    }),
  },
});
