package com.sajilo.split;

import android.content.Context;
import android.view.View;
import android.widget.LinearLayout;

import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;

/**
 * A short list that follows its data. Only entries that changed are rebuilt, so
 * scrolling, opened details and half-finished taps survive a background sync.
 */
final class LiveList extends LinearLayout {
    static final class Item {
        final String key;
        final String signature;
        final Supplier<View> build;
        /** @param signature everything the entry shows; a different value rebuilds it */
        Item(String key, String signature, Supplier<View> build) {
            this.key = key;
            this.signature = signature;
            this.build = build;
        }
    }

    private final Map<String, View> views = new HashMap<>();
    private final Map<String, String> signatures = new HashMap<>();

    LiveList(Context context) {
        super(context);
        setOrientation(VERTICAL);
    }

    void show(List<Item> items) {
        Set<String> wanted = new HashSet<>();
        for (Item item : items) {
            wanted.add(item.key);
            if (views.containsKey(item.key) && !item.signature.equals(signatures.get(item.key))) forget(item.key);
        }
        for (String key : new HashSet<>(views.keySet())) if (!wanted.contains(key)) forget(key);
        for (int index = 0; index < items.size(); index++) {
            Item item = items.get(index);
            View view = views.get(item.key);
            if (view == null) {
                view = item.build.get();
                views.put(item.key, view);
                signatures.put(item.key, item.signature);
            }
            if (getChildAt(index) == view) continue;
            if (view.getParent() == this) removeView(view);
            addView(view, index);
        }
    }

    View find(String key) { return views.get(key); }

    private void forget(String key) {
        removeView(views.remove(key));
        signatures.remove(key);
    }
}
