package com.sajilo.split;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Calendar;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;

public class FormatTest {
    @Test public void groupsRupeesTheNepaliWay() {
        assertEquals("0", Format.grouped(0));
        assertEquals("999", Format.grouped(999));
        assertEquals("1,500", Format.grouped(1500));
        assertEquals("1,24,350", Format.grouped(124350));
        assertEquals("9,99,99,999", Format.grouped(99999999));
        assertEquals("रु\u00a01,850", Format.money(-1850));
    }

    @Test public void usesFirstNamesUntilTwoPeopleShareOne() {
        List<String> everyone = Arrays.asList("Kiran Shrestha", "Kiran Thapa", "Sujata Aryal");
        assertEquals("Sujata", Format.shortName("Sujata Aryal", everyone));
        assertEquals("Kiran Thapa", Format.shortName("Kiran Thapa", everyone));
        assertEquals("RK", Format.initials("Roshan Kumar Basyal"));
        assertEquals("A", Format.initials("Anish"));
    }

    @Test public void listsPeopleInASentence() {
        assertEquals("", Format.listNames(Collections.emptyList()));
        assertEquals("A", Format.listNames(Collections.singletonList("A")));
        assertEquals("A and B", Format.listNames(Arrays.asList("A", "B")));
        assertEquals("A, B and C", Format.listNames(Arrays.asList("A", "B", "C")));
        assertEquals("A, B and 2 others", Format.listNames(Arrays.asList("A", "B", "C", "D")));
    }

    @Test public void saysWhenInWords() {
        Date now = at(2026, Calendar.DECEMBER, 23, 14);
        assertEquals("Just now", Format.ago(iso(new Date(now.getTime() + 5_000)), now));
        assertEquals("5 min ago", Format.ago(iso(new Date(now.getTime() - 5 * 60_000)), now));
        assertEquals("2 h ago", Format.ago(iso(new Date(now.getTime() - 125 * 60_000)), now));
        assertEquals("Yesterday", Format.ago(iso(at(2026, Calendar.DECEMBER, 22, 23)), now));
        assertEquals("Friday", Format.day(iso(at(2026, Calendar.DECEMBER, 18, 9)), now));
        assertEquals("3 Dec", Format.day(iso(at(2026, Calendar.DECEMBER, 3, 9)), now));
        assertEquals("9 Sep 2025", Format.day(iso(at(2025, Calendar.SEPTEMBER, 9, 9)), now));
        assertEquals("", Format.day("not a date", now));
    }

    private static Date at(int year, int month, int day, int hour) {
        Calendar calendar = Calendar.getInstance();
        calendar.clear();
        calendar.set(year, month, day, hour, 0);
        return calendar.getTime();
    }

    private static String iso(Date value) { return new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSSXXX", Locale.US).format(value); }
}
