package com.sajilo.split;

import android.content.Context;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.TextView;

/** One side of a balance: green for what is coming to you, red for what you owe, plain when there is nothing. */
final class BalanceTile extends LinearLayout {
    private final TextView label;
    private final AmountText amount;

    BalanceTile(Context context) {
        super(context);
        setOrientation(VERTICAL);
        setGravity(Gravity.CENTER_VERTICAL);
        int side = NativeUi.dp(context, 14);
        setPadding(side, NativeUi.dp(context, 11), side, NativeUi.dp(context, 9));
        label = NativeUi.text(context, "", 14.5f, NativeUi.SOFT, NativeUi.MEDIUM);
        addView(label, NativeUi.size(context, -1, -2));
        amount = new AmountText(context);
        addView(amount, NativeUi.below(context, -1, AmountText.HEIGHT, 3));
    }

    /** @param balance positive when it is owed to you, negative when you owe it */
    void show(String title, long balance) {
        boolean owed = balance > 0;
        boolean settled = balance == 0;
        label.setText(title);
        amount.setTextColor(settled ? NativeUi.SOFT : owed ? NativeUi.OWED : NativeUi.OWE);
        amount.setAmount(Math.abs(balance));
        setBackground(Glass.lit(getContext(), NativeUi.outlined(
            getContext(),
            settled ? NativeUi.PAPER : owed ? NativeUi.OWED_SOFT : NativeUi.OWE_SOFT,
            settled ? NativeUi.RULE : owed ? NativeUi.OWED_RULE : NativeUi.OWE_RULE,
            18
        ), 18));
    }
}
