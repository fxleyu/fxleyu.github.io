# frozen_string_literal: true

require "set"

# Public snapshots are data only. Never evaluate supplied strings as Liquid or Markdown.
module FXLEYU
  class Library < Jekyll::Generator
    safe true

    FIELDS = %w[slug title author publisher publishedDate isbn category status description
                coverUrl doubanUrl doubanRating ratingUpdatedAt review articleUrl].freeze
    EXTENDED_FIELDS = (FIELDS + %w[medium location notes]).freeze
    MEDIA = { "paper" => "纸书", "ebook" => "电子书", "audio" => "有声书" }.freeze
    NOTE_FIELDS = %w[title chapter kind content quote tags].freeze
    NOTE_KINDS = { "note" => "笔记", "highlight" => "摘录", "thought" => "想法" }.freeze
    STATUS = { "reading" => "在读", "unread" => "想读", "finished" => "已读",
               "paused" => "暂停", "unknown" => "未标记" }.freeze
    LEGACY_STATUS = STATUS.merge("paused" => "挂起", "unknown" => "未确认").freeze

    def generate(site)
      snapshot = site.data.fetch("library")
      ensure_valid(snapshot.is_a?(Hash) && snapshot.keys.sort == %w[books version] &&
                   snapshot["version"].is_a?(String) && !snapshot["version"].empty? &&
                   snapshot["books"].is_a?(Array), "snapshot")

      posts = site.posts.docs.to_h { |post| [post.url, post.data["title"]] }
      entries = {}
      labels = STATUS.transform_values { [] }
      snapshot["books"].each do |book|
        check_book(book)
        slug = book["slug"]
        ensure_valid(!entries.key?(slug), "duplicate slug")
        article = book["articleUrl"].delete_prefix("https://fxleyu.github.io")
        seed = slug.bytes.reduce(0) { |sum, byte| (sum * 31 + byte) % 65521 }
        label = status_label(book)
        labels[book["status"]] << label
        entries[slug] = {
          "status" => label,
          "medium" => MEDIA[book["medium"]],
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
      # Actions overlays the current release on the checked-in catalog. Never
      # copy a checked-in cover after its last book has been withdrawn.
      covers = snapshot["books"].to_set { |book| book["coverUrl"] }
      site.static_files.reject! do |file|
        path = File.join("/", file.relative_path)
        path.start_with?("/library/covers/") && !covers.include?(path)
      end
      site.data["shelf"] = {
        "entries" => entries, "statuses" => labels.transform_values { |values| values.uniq.join(" / ") },
        "note_kinds" => NOTE_KINDS,
        "categories" => entries.values.map { |entry| entry["category"] }.uniq
      }
    end

    private

    def status_label(book)
      return STATUS.fetch(book["status"]) if book.key?("medium")

      # The original 2019 inventory did not assert intent to read.
      return "未读" if book["status"] == "unread" && book["slug"].match?(/\Adouban-\d+\z/)

      LEGACY_STATUS.fetch(book["status"])
    end

    def ensure_valid(ok, field)
      raise Jekyll::Errors::FatalException, "Invalid public library #{field}" unless ok
    end

    def check_note(note)
      ensure_valid(note.is_a?(Hash) && note.keys.sort == NOTE_FIELDS.sort, "note fields")
      ensure_valid((NOTE_FIELDS - ["tags"]).all? { |key| note[key].is_a?(String) }, "note field type")
      ensure_valid(NOTE_KINDS.key?(note["kind"]), "note kind")
      ensure_valid(note["tags"].is_a?(Array) && note["tags"].all?(String), "note tags")
    end

    def check_book(book)
      ensure_valid(book.is_a?(Hash), "book")
      extended = book.key?("medium")
      ensure_valid(book.keys.sort == (extended ? EXTENDED_FIELDS : FIELDS).sort, "field list")
      ensure_valid((FIELDS - ["doubanRating"]).all? { |key| book[key].is_a?(String) }, "field type")
      if extended
        ensure_valid(MEDIA.key?(book["medium"]) && book["location"].is_a?(String), "medium or location")
        ensure_valid(book["notes"].is_a?(Array), "notes")
        book["notes"].each { |note| check_note(note) }
      end
      ensure_valid(!book["title"].strip.empty? && STATUS.key?(book["status"]), "title or status")
      ensure_valid(book["slug"].match?(/\A[a-zA-Z0-9][a-zA-Z0-9_-]*\z/), "slug")
      ensure_valid(book["articleUrl"].empty? || book["articleUrl"].match?(%r{\A(?:https://fxleyu\.github\.io)?/(?!/)[^\s\\?#]*\z}), "article link")
      cover = book["coverUrl"]
      ensure_valid(cover.empty? || cover.match?(%r{\A/img/library/[\w-]+\.(?:svg|png|webp|jpe?g)\z}i) ||
                   cover.match?(%r{\A/library/covers/[a-f0-9]{64}\.(?:png|webp|jpg)\z}) ||
                   (!extended && cover.match?(%r{\A/library/covers/[\w-]+\.(?:png|webp|jpe?g)\z}i)), "cover link")
      ensure_valid(book["doubanUrl"].empty? || book["doubanUrl"].match?(%r{\Ahttps://book\.douban\.com/subject/\d+/?\z}), "Douban link")
      score = book["doubanRating"]
      return if score.nil?

      ensure_valid(score.is_a?(Numeric) && score.between?(0, 10) && !book["doubanUrl"].empty? &&
                   book["ratingUpdatedAt"].match?(/\A\d{4}-\d{2}-\d{2}(?:T.*)?\z/), "rating or source")
    end
  end
end
