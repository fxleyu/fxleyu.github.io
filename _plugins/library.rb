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
    NOTE_KINDS = { "note" => "笔记", "highlight" => "划线", "thought" => "想法" }.freeze
    STATUS = { "reading" => "在读", "unread" => "想读", "finished" => "已读",
               "paused" => "暂停", "unknown" => "未标记" }.freeze
    FILTERS = { "reading" => STATUS["reading"], "legacy-unread" => "未读" }.merge(STATUS).freeze

    def generate(site)
      snapshot = site.data.fetch("library")
      ensure_valid(snapshot.is_a?(Hash) && snapshot.keys.sort == %w[books version] &&
                   snapshot["version"].is_a?(String) && !snapshot["version"].empty? &&
                   snapshot["books"].is_a?(Array), "snapshot")

      posts = site.posts.docs.to_h { |post| [post.url, post.data["title"]] }
      entries = {}
      counts = Hash.new(0)
      snapshot["books"].each do |book|
        check_book(book)
        slug = book["slug"]
        ensure_valid(!entries.key?(slug), "duplicate slug")
        article = book["articleUrl"].delete_prefix("https://fxleyu.github.io")
        seed = slug.bytes.reduce(0) { |sum, byte| (sum * 31 + byte) % 65521 }
        # Releases can add medium/notes to the 2019 inventory without changing
        # its original meaning. Only new records express intent to read.
        status = book["status"]
        status = "legacy-unread" if status == "unread" && slug.match?(/\Adouban-\d+\z/)
        counts[status] += 1
        category = book["category"].strip
        category = "未分类" if category.empty?
        entries[slug] = {
          "status" => FILTERS.fetch(status), "filter" => status,
          "medium" => MEDIA[book["medium"]],
          "rating" => book["doubanRating"].nil? ? nil : format("%.1f", book["doubanRating"]),
          "category" => category, "group" => browse_group(category),
          "article" => article, "articleTitle" => posts[article] || "站内文章",
          "cover" => !book["coverUrl"].empty? && File.file?(site.in_source_dir(book["coverUrl"])),
          "color" => seed % 9, "motif" => seed / 9 % 4
        }.merge(reading_details(book))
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
      by_title = snapshot["books"].group_by { |book| book["title"].sub(/[（(][^（）()]+[）)]\s*\z/, "").strip }
      by_title.each_value do |editions|
        next if editions.size == 1

        years = editions.group_by { |book| book["publishedDate"][/\A\d{4}/] }
        editions.each do |book|
          entry = entries.fetch(book["slug"])
          year = book["publishedDate"][/\A\d{4}/]
          parts = [year && "#{year} 年版", entry["medium"]]
          parts << "ISBN #{book['isbn']}" if !book["isbn"].empty? && years[year].size > 1
          entry["edition"] = parts.compact.join(" · ")
        end
      end
      site.data["shelf"] = {
        "entries" => entries, "statuses" => FILTERS, "counts" => counts,
        "media" => MEDIA.select { |key, _| snapshot["books"].any? { |b| b["medium"] == key } },
        "note_kinds" => NOTE_KINDS,
        "groups" => entries.values.group_by { |entry| entry["group"] }.transform_values do |items|
          items.map { |entry| entry["category"] }.uniq
        end
      }
    end

    private

    def browse_group(category)
      case category
      when /\A(计算机|软件|技术|数据科学|分布式|模式|编程|人工智能|互联网)/ then "技术"
      when /\A数学/ then "数学"
      when /\A历史/ then "历史"
      when /\A心理/ then "心理"
      when /\A哲学/ then "哲学"
      else category[/\A[^\/／-]+/]&.strip || category
      end
    end

    # The release stores platform reviews and progress as labelled plain text.
    # Keep the wire format intact and assign anchors before grouping by chapter.
    def reading_details(book)
      review, _, personal = book["review"].partition(/(?:\A|\n\n)我的微信读书评价\n/)
      review, _, platform = review.partition(/(?:\A|\n\n)微信读书评分\n/)
      stats, notes = book.fetch("notes", []).partition do |note|
        note["kind"] == "note" && note["title"] == "微信读书阅读统计" && note["chapter"].empty? &&
          note["tags"].empty? && note["quote"].empty?
      end
      progress = stats.map { |n| n["content"] }.join(" · ")
      if progress[/进度 ([\d.]+)%/, 1].to_f.positive?
        progress = progress.split(" · ").reject { |v| v == "阅读时长 0 秒" }.join(" · ")
      end
      numbered = notes.each_with_index.map { |note, i| note.merge("number" => i + 1) }
      kinds = notes.map { |note| note["kind"] }.uniq
      chapters = numbered.group_by { |note| note["chapter"].strip }.map do |title, items|
        types = items.group_by { |n| n["kind"] }.map { |kind, list| "#{list.size} 条#{NOTE_KINDS.fetch(kind)}" }
        { "title" => title.empty? ? "未分章节" : title, "notes" => items, "summary" => types.join(" · ") }
      end
      {
        "review" => [review, personal].reject(&:empty?).join("\n\n"), "platform" => platform,
        "stats" => progress.sub(/\A进度 [\d.]+%(?: · |\z)/, ""), "progress" => progress[/\A进度 ([\d.]+%)/, 1],
        "noteCount" => notes.size, "noteLabel" => kinds.size == 1 ? NOTE_KINDS.fetch(kinds.first) : "笔记",
        "chapters" => chapters
      }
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
