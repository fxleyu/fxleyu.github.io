# frozen_string_literal: true

# Public snapshots are data only. Never evaluate supplied strings as Liquid or Markdown.
module FXLEYU
  class Library < Jekyll::Generator
    safe true

    FIELDS = %w[slug title author publisher publishedDate isbn category status description
                coverUrl doubanUrl doubanRating ratingUpdatedAt review articleUrl].freeze
    STATUS = { "reading" => "在读", "unread" => "未读", "finished" => "已读",
               "paused" => "挂起", "unknown" => "未确认" }.freeze

    def generate(site)
      snapshot = site.data.fetch("library")
      ensure_valid(snapshot.is_a?(Hash) && snapshot.keys.sort == %w[books version] &&
                   snapshot["version"].is_a?(String) && !snapshot["version"].empty? &&
                   snapshot["books"].is_a?(Array), "snapshot")

      posts = site.posts.docs.to_h { |post| [post.url, post.data["title"]] }
      entries = {}
      unread_labels = []
      snapshot["books"].each do |book|
        check_book(book)
        slug = book["slug"]
        ensure_valid(!entries.key?(slug), "duplicate slug")
        article = book["articleUrl"].delete_prefix("https://fxleyu.github.io")
        seed = slug.bytes.reduce(0) { |sum, byte| (sum * 31 + byte) % 65521 }
        # The old public inventory recorded unread books without asserting intent to read.
        label = STATUS.fetch(book["status"])
        if book["status"] == "unread"
          label = slug.match?(/\Adouban-\d+\z/) ? "未读" : "想读"
          unread_labels << label
        end
        entries[slug] = {
          "status" => label,
          "rating" => book["doubanRating"].nil? ? nil : format("%.1f", book["doubanRating"]),
          "category" => book["category"].empty? ? "未分类" : book["category"],
          "article" => article, "articleTitle" => posts[article] || "站内文章",
          "cover" => !book["coverUrl"].empty? && File.file?(site.in_source_dir(book["coverUrl"])),
          "color" => seed % 9, "motif" => seed / 9 % 4
        }
        page = Jekyll::PageWithoutAFile.new(site, site.source, "library/b/#{slug}", "book.html")
        page.content = ""
        page.data.merge!("permalink" => "/library/b/#{slug}/", "layout" => "book", "title" => book["title"], "book" => book,
                         "description" => [book["title"], book["author"], "风雪乐雨的个人图书馆"].reject(&:empty?).join(" · "))
        site.pages << page
      end
      site.data["shelf"] = {
        "entries" => entries, "statuses" => STATUS.merge("unread" => unread_labels.uniq.join(" / ")),
        "categories" => entries.values.map { |entry| entry["category"] }.uniq
      }
    end

    private

    def ensure_valid(ok, field)
      raise Jekyll::Errors::FatalException, "Invalid public library #{field}" unless ok
    end

    def check_book(book)
      ensure_valid(book.is_a?(Hash) && book.keys.sort == FIELDS.sort, "field list")
      ensure_valid((FIELDS - ["doubanRating"]).all? { |key| book[key].is_a?(String) }, "field type")
      ensure_valid(!book["title"].strip.empty? && STATUS.key?(book["status"]), "title or status")
      ensure_valid(book["slug"].match?(/\A[a-zA-Z0-9][a-zA-Z0-9_-]*\z/), "slug")
      ensure_valid(book["articleUrl"].empty? || book["articleUrl"].match?(%r{\A(?:https://fxleyu\.github\.io)?/(?!/)[^\s\\?#]*\z}), "article link")
      ensure_valid(book["coverUrl"].empty? ||
                   book["coverUrl"].match?(%r{\A/(?:img/library/[\w-]+\.(?:svg|png|webp|jpe?g)|library/covers/[\w-]+\.(?:png|webp|jpe?g))\z}i), "cover link")
      ensure_valid(book["doubanUrl"].empty? || book["doubanUrl"].match?(%r{\Ahttps://book\.douban\.com/subject/\d+/?\z}), "Douban link")
      score = book["doubanRating"]
      return if score.nil?

      ensure_valid(score.is_a?(Numeric) && score.between?(0, 10) && !book["doubanUrl"].empty? &&
                   book["ratingUpdatedAt"].match?(/\A\d{4}-\d{2}-\d{2}(?:T.*)?\z/), "rating or source")
    end
  end
end
