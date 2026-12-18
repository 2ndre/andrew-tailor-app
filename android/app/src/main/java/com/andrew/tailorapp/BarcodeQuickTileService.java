package com.andrew.tailorapp;

import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

public class BarcodeQuickTileService extends TileService {

    @Override
    public void onTileAdded() {
        super.onTileAdded();
        syncTileState();
    }

    @Override
    public void onStartListening() {
        super.onStartListening();
        syncTileState();
    }

    private void syncTileState() {
        try {
            Tile tile = getQsTile();
            if (tile != null) {
                tile.setLabel(getString(R.string.tile_barcode_label));
                tile.setState(Tile.STATE_ACTIVE);
                tile.updateTile();
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onClick() {
        super.onClick();
        Intent intent = new Intent(this, InstantBarcodeActivity.class);
        intent.setAction("com.andrew.tailorapp.ACTION_INSTANT_BARCODE");
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                PendingIntent pi = PendingIntent.getActivity(
                    this,
                    4041,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                startActivityAndCollapse(pi);
            } else {
                launchLegacy(intent);
            }
        } catch (Exception e) {
            try {
                startActivity(intent);
            } catch (Exception ignored) {}
        }
    }

    @SuppressWarnings("deprecation")
    private void launchLegacy(Intent intent) {
        startActivityAndCollapse(intent);
    }
}

