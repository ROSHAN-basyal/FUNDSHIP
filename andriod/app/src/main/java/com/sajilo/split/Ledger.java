package com.sajilo.split;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Reads the server's snapshot the way the screens need it. The web app has the same rules. */
final class Ledger {
    static final long MAX_AMOUNT = 99_999_999L;
    static final int MAX_PURPOSE = 140;

    private Ledger() {}

    static final class Person {
        final String id;
        final String name;
        /** Positive when they owe you. */
        final long amount;
        Person(String id, String name, long amount) { this.id = id; this.name = name; this.amount = amount; }
    }

    /** One lend you made that someone still has to confirm. A split is one entry. */
    static final class Sent {
        final String key;
        final List<JSONObject> waiting = new ArrayList<>();
        /** Every share of this lend, whatever its status. */
        final List<JSONObject> shares = new ArrayList<>();
        Sent(String key) { this.key = key; }
        String purpose() { return text(waiting.get(0), "purpose"); }
        String createdAt() { return text(waiting.get(0), "createdAt"); }
        long waitingTotal() {
            long total = 0;
            for (JSONObject item : waiting) total += item.optLong("amount");
            return total;
        }
    }

    static List<JSONObject> objects(JSONArray array) {
        List<JSONObject> values = new ArrayList<>();
        for (int index = 0; array != null && index < array.length(); index++) {
            JSONObject value = array.optJSONObject(index);
            if (value != null) values.add(value);
        }
        return values;
    }

    /** Android's optString turns a JSON null into the word "null". */
    static String text(JSONObject item, String key) {
        return item == null || item.isNull(key) ? "" : item.optString(key);
    }

    static String userId(JSONObject data) { return text(data.optJSONObject("user"), "id"); }
    static List<JSONObject> incoming(JSONObject data) { return payments(data, "incoming"); }
    static List<JSONObject> outgoing(JSONObject data) { return payments(data, "outgoing"); }
    static List<JSONObject> connections(JSONObject data) { return objects(data.optJSONArray("connections")); }

    static List<JSONObject> connectionRequests(JSONObject data, boolean outgoing) {
        List<JSONObject> result = new ArrayList<>();
        for (JSONObject item : objects(data.optJSONArray("connectionRequests"))) {
            if (item.optBoolean("outgoing") == outgoing) result.add(item);
        }
        return result;
    }

    static List<String> connectionNames(JSONObject data) {
        List<String> names = new ArrayList<>();
        for (JSONObject person : connections(data)) names.add(text(person, "name"));
        return names;
    }

    /** Everyone you can lend to: open balances first, then the rest by name. */
    static List<Person> people(JSONObject data) {
        Map<String, Person> people = new LinkedHashMap<>();
        for (JSONObject item : connections(data)) {
            String id = text(item, "id");
            people.put(id, new Person(id, text(item, "name"), 0));
        }
        for (JSONObject item : objects(data.optJSONArray("ledger"))) {
            String id = text(item, "personId");
            Person known = people.get(id);
            people.put(id, known == null
                ? new Person(id, text(item, "name"), item.optLong("amount"))
                : new Person(id, known.name, item.optLong("amount")));
        }
        List<Person> result = new ArrayList<>(people.values());
        result.sort((a, b) -> {
            int byAmount = Long.compare(Math.abs(b.amount), Math.abs(a.amount));
            return byAmount != 0 ? byAmount : a.name.compareToIgnoreCase(b.name);
        });
        return result;
    }

    static Person person(JSONObject data, String id) {
        for (Person person : people(data)) if (person.id.equals(id)) return person;
        return null;
    }

    /** Connections, with the people you dealt with last at the front. */
    static List<JSONObject> peopleByRecency(JSONObject data) {
        String me = userId(data);
        Map<String, String> last = new HashMap<>();
        for (JSONObject item : everything(data)) {
            String other = text(item, text(item, "payerId").equals(me) ? "payeeId" : "payerId");
            String at = text(item, "createdAt");
            String known = last.get(other);
            if (known == null || at.compareTo(known) > 0) last.put(other, at);
        }
        List<JSONObject> result = connections(data);
        result.sort((a, b) -> {
            String lastA = last.getOrDefault(text(a, "id"), "");
            String lastB = last.getOrDefault(text(b, "id"), "");
            int byTime = lastB.compareTo(lastA);
            return byTime != 0 ? byTime : text(a, "name").compareToIgnoreCase(text(b, "name"));
        });
        return result;
    }

    static List<Sent> waiting(JSONObject data) {
        Map<String, Sent> groups = new LinkedHashMap<>();
        for (JSONObject item : outgoing(data)) {
            String split = text(item, "splitId");
            String key = split.isEmpty() ? text(item, "id") : split;
            Sent entry = groups.get(key);
            if (entry == null) groups.put(key, entry = new Sent(key));
            entry.waiting.add(item);
            entry.shares.add(item);
        }
        String me = userId(data);
        for (JSONObject item : objects(data.optJSONArray("transactions"))) {
            Sent entry = groups.get(text(item, "splitId"));
            if (entry != null && me.equals(text(item, "initiatorId"))) entry.shares.add(item);
        }
        return new ArrayList<>(groups.values());
    }

    /** Everything between you and one person, newest first. */
    static List<JSONObject> historyWith(JSONObject data, String personId) {
        Map<String, JSONObject> seen = new LinkedHashMap<>();
        for (JSONObject item : everything(data)) {
            if (personId.equals(text(item, "payerId")) || personId.equals(text(item, "payeeId"))) seen.put(text(item, "id"), item);
        }
        List<JSONObject> result = new ArrayList<>(seen.values());
        result.sort((a, b) -> text(b, "createdAt").compareTo(text(a, "createdAt")));
        return result;
    }

    /**
     * Splits a total evenly, using the same rule as the server: whoever paid keeps
     * the leftover rupees, or the first person when the payer is not included.
     */
    static Map<String, Long> equalShares(long total, List<String> ids, String payerId) {
        Map<String, Long> shares = new LinkedHashMap<>();
        if (ids.isEmpty()) return shares;
        long each = total / ids.size();
        for (String id : ids) shares.put(id, each);
        String keeper = ids.contains(payerId) ? payerId : ids.get(0);
        shares.put(keeper, each + total - each * ids.size());
        return shares;
    }

    private static List<JSONObject> payments(JSONObject data, String side) {
        JSONObject payments = data.optJSONObject("payments");
        return payments == null ? new ArrayList<>() : objects(payments.optJSONArray(side));
    }

    private static List<JSONObject> everything(JSONObject data) {
        List<JSONObject> all = incoming(data);
        all.addAll(outgoing(data));
        all.addAll(objects(data.optJSONArray("transactions")));
        return all;
    }
}
