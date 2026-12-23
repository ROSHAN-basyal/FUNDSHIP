package com.sajilo.split;

import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Wording for amounts, names and dates. Uses no Android classes, so it is unit tested. */
final class Format {
    private Format() {}

    /** 124350 becomes "1,24,350". */
    static String grouped(long amount) {
        String digits = Long.toString(Math.abs(amount));
        if (digits.length() <= 3) return digits;
        StringBuilder result = new StringBuilder(digits.substring(digits.length() - 3));
        for (int end = digits.length() - 3; end > 0; end -= 2) {
            result.insert(0, ',').insert(0, digits, Math.max(0, end - 2), end);
        }
        return result.toString();
    }

    /** "रु 1,24,350", with a space that never breaks across lines. */
    static String money(long amount) { return "रु\u00a0" + grouped(amount); }

    static String initials(String name) {
        StringBuilder result = new StringBuilder();
        for (String part : name.trim().split("\\s+")) {
            if (part.isEmpty() || result.codePointCount(0, result.length()) == 2) continue;
            result.appendCodePoint(part.codePointAt(0));
        }
        return result.toString().toUpperCase(Locale.ROOT);
    }

    static String firstName(String name) { return name.trim().split("\\s+")[0]; }

    /** First name, or the full name when someone else shares that first name. */
    static String shortName(String name, List<String> everyone) {
        String first = firstName(name);
        Set<String> shared = new HashSet<>();
        for (String other : everyone) if (firstName(other).equalsIgnoreCase(first)) shared.add(other);
        return shared.size() > 1 ? name : first;
    }

    /** "Nawaraj", "Nawaraj and Sujata", "Nawaraj, Sujata and 2 others". */
    static String listNames(List<String> names) {
        int count = names.size();
        if (count == 0) return "";
        if (count == 1) return names.get(0);
        if (count > 3) return names.get(0) + ", " + names.get(1) + " and " + (count - 2) + " others";
        return String.join(", ", names.subList(0, count - 1)) + " and " + names.get(count - 1);
    }

    static String day(String iso) { return day(iso, new Date()); }

    static String day(String iso, Date now) {
        Date value = parse(iso);
        if (value == null) return "";
        long days = Math.round((dayStart(now) - dayStart(value)) / 86_400_000d);
        if (days == 0) return "Today";
        if (days == 1) return "Yesterday";
        if (days > 1 && days < 7) return new SimpleDateFormat("EEEE", Locale.UK).format(value);
        boolean sameYear = year(value) == year(now);
        // "MMM" gives "Sept" on some versions, so the short names are spelled out here.
        String month = "JanFebMarAprMayJunJulAugSepOctNovDec".substring(month(value) * 3, month(value) * 3 + 3);
        return new SimpleDateFormat("d", Locale.UK).format(value) + " " + month + (sameYear ? "" : " " + year(value));
    }

    static String ago(String iso) { return ago(iso, new Date()); }

    static String ago(String iso, Date now) {
        Date value = parse(iso);
        if (value == null) return "";
        long minutes = Math.floorDiv(now.getTime() - value.getTime(), 60_000L);
        if (minutes < 1) return "Just now";
        if (minutes < 60) return minutes + " min ago";
        String day = day(iso, now);
        return "Today".equals(day) ? minutes / 60 + " h ago" : day;
    }

    private static Date parse(String iso) {
        for (String pattern : new String[] { "yyyy-MM-dd'T'HH:mm:ss.SSSXXX", "yyyy-MM-dd'T'HH:mm:ssXXX" }) {
            try { return new SimpleDateFormat(pattern, Locale.US).parse(iso); }
            catch (ParseException ignored) { /* Try the next pattern. */ }
        }
        return null;
    }

    private static Calendar calendar(Date value) {
        Calendar calendar = Calendar.getInstance();
        calendar.setTime(value);
        return calendar;
    }

    private static int year(Date value) { return calendar(value).get(Calendar.YEAR); }
    private static int month(Date value) { return calendar(value).get(Calendar.MONTH); }

    private static long dayStart(Date value) {
        Calendar calendar = calendar(value);
        calendar.set(Calendar.HOUR_OF_DAY, 0);
        calendar.set(Calendar.MINUTE, 0);
        calendar.set(Calendar.SECOND, 0);
        calendar.set(Calendar.MILLISECOND, 0);
        return calendar.getTimeInMillis();
    }
}
