package com.guiwei.housekeep;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(SavePngPlugin.class);
        super.onCreate(state);
    }
}
