#!/usr/bin/env python3
"""Applies ZScan launcher icons, adaptive icons, splash screens, strings, and AndroidManifest permissions."""

from __future__ import annotations

import os
import shutil
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ANDROID_NS = "http://schemas.android.com/apk/res/android"
ET.register_namespace("android", ANDROID_NS)

REPO_ROOT = Path(__file__).resolve().parent.parent
ASSETS_RES = REPO_ROOT / "android-assets" / "res"
ANDROID_APP = REPO_ROOT / "android" / "app" / "src" / "main"
TARGET_RES = ANDROID_APP / "res"
MANIFEST_PATH = ANDROID_APP / "AndroidManifest.xml"


def _disp(p: Path) -> str:
    try:
        return str(p.relative_to(REPO_ROOT))
    except ValueError:
        return str(p)


def a(name: str) -> str:
    return f"{{{ANDROID_NS}}}{name}"


def copy_icons_and_splashes() -> None:
    if not ASSETS_RES.exists():
        raise FileNotFoundError(f"Missing icon assets directory: {ASSETS_RES}")
    if not TARGET_RES.exists():
        raise FileNotFoundError(f"Missing Android res directory: {TARGET_RES}")

    # Remove default Capacitor/Gradle adaptive icon layers so nothing falls back to the stock icon.
    stale_files = [
        TARGET_RES / "drawable-v24" / "ic_launcher_foreground.xml",
        TARGET_RES / "drawable" / "ic_launcher_background.xml",
        TARGET_RES / "drawable" / "ic_launcher_foreground.xml",
    ]
    for stale in stale_files:
        if stale.exists():
            stale.unlink()
            print(f"Removed default asset: {_disp(stale)}")

    # Copy all ZScan launcher PNGs, adaptive icon XMLs, monochrome vector, colors, and splash assets.
    for src in sorted(ASSETS_RES.rglob("*")):
        if src.is_dir():
            continue
        rel = src.relative_to(ASSETS_RES)
        dst = TARGET_RES / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        print(f"Installed ZScan asset: {_disp(dst)}")

    # Overwrite every Capacitor-generated portrait & landscape splash.png so stock splash never appears.
    portrait_splash = ASSETS_RES / "drawable" / "splash.png"
    landscape_splash = ASSETS_RES / "drawable" / "splash_land.png"
    for folder in sorted(TARGET_RES.iterdir()):
        if not folder.is_dir():
            continue
        target_splash = folder / "splash.png"
        if folder.name.startswith("drawable-port"):
            shutil.copy2(portrait_splash, target_splash)
            print(f"Replaced splash: {_disp(target_splash)}")
        elif folder.name.startswith("drawable-land"):
            shutil.copy2(landscape_splash, target_splash)
            print(f"Replaced splash: {_disp(target_splash)}")


def patch_manifest() -> None:
    if not MANIFEST_PATH.exists():
        raise FileNotFoundError(f"Missing AndroidManifest.xml: {MANIFEST_PATH}")

    tree = ET.parse(MANIFEST_PATH)
    root = tree.getroot()

    # Ensure required runtime permissions are declared.
    required_permissions = [
        "android.permission.INTERNET",
        "android.permission.CAMERA",
        "android.permission.VIBRATE",
    ]
    existing_perms = {
        el.attrib.get(a("name"))
        for el in root.findall("uses-permission")
    }
    for perm in required_permissions:
        if perm not in existing_perms:
            el = ET.SubElement(root, "uses-permission")
            el.set(a("name"), perm)
            print(f"Added permission: {perm}")

    # Declare camera hardware features as optional so all Android phones & tablets can install the APK.
    optional_features = [
        "android.hardware.camera",
        "android.hardware.camera.autofocus",
    ]
    existing_features = {
        el.attrib.get(a("name"))
        for el in root.findall("uses-feature")
    }
    for feat in optional_features:
        if feat not in existing_features:
            el = ET.SubElement(root, "uses-feature")
            el.set(a("name"), feat)
            el.set(a("required"), "false")
            print(f"Added optional feature: {feat}")

    # Explicitly bind ZScan launcher icons & secure defaults on <application>.
    app_el = root.find("application")
    if app_el is None:
        raise RuntimeError("No <application> element found in AndroidManifest.xml")

    app_el.set(a("icon"), "@mipmap/ic_launcher")
    app_el.set(a("roundIcon"), "@mipmap/ic_launcher_round")
    app_el.set(a("label"), "@string/app_name")
    app_el.set(a("usesCleartextTraffic"), "false")

    ET.indent(tree, space="    ")
    tree.write(MANIFEST_PATH, encoding="utf-8", xml_declaration=True)
    print(f"Patched manifest: {_disp(MANIFEST_PATH)}")


def patch_strings() -> None:
    strings_path = TARGET_RES / "values" / "strings.xml"
    if not strings_path.exists():
        return

    tree = ET.parse(strings_path)
    root = tree.getroot()
    desired = {
        "app_name": "ZScan",
        "title_activity_main": "ZScan",
    }
    updated = set()
    for el in root.findall("string"):
        name = el.attrib.get("name")
        if name in desired:
            el.text = desired[name]
            updated.add(name)

    for name, val in desired.items():
        if name not in updated:
            el = ET.SubElement(root, "string")
            el.set("name", name)
            el.text = val

    ET.indent(tree, space="    ")
    tree.write(strings_path, encoding="utf-8", xml_declaration=True)
    print(f"Patched strings: {_disp(strings_path)}")


def write_android12_splash_styles() -> None:
    # Scoped to values-v31 so Android 7–11 builds remain 100% clean.
    v31_dir = TARGET_RES / "values-v31"
    v31_dir.mkdir(parents=True, exist_ok=True)
    styles_v31 = v31_dir / "styles.xml"
    styles_v31.write_text(
        """<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:windowSplashScreenBackground">#1E5F4B</item>
        <item name="android:windowSplashScreenAnimatedIcon">@drawable/splash_icon</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
    </style>
</resources>
""",
        encoding="utf-8",
    )
    print(f"Wrote Android 12+ splash style: {_disp(styles_v31)}")


def verify_branding() -> None:
    required_paths = [
        TARGET_RES / "mipmap-anydpi-v26" / "ic_launcher.xml",
        TARGET_RES / "mipmap-anydpi-v26" / "ic_launcher_round.xml",
        TARGET_RES / "drawable" / "ic_launcher_background.xml",
        TARGET_RES / "drawable" / "ic_launcher_foreground.xml",
        TARGET_RES / "drawable" / "ic_launcher_monochrome.xml",
        TARGET_RES / "mipmap-xxxhdpi" / "ic_launcher.png",
        TARGET_RES / "mipmap-xxxhdpi" / "ic_launcher_round.png",
        TARGET_RES / "drawable" / "splash.png",
        TARGET_RES / "drawable" / "splash_icon.png",
    ]
    missing = [_disp(p) for p in required_paths if not p.exists()]
    if missing:
        raise RuntimeError(f"Missing expected Android branding assets: {missing}")

    # Confirm adaptive icon XML points strictly to ZScan's vector drawables.
    for icon_xml in [
        TARGET_RES / "mipmap-anydpi-v26" / "ic_launcher.xml",
        TARGET_RES / "mipmap-anydpi-v26" / "ic_launcher_round.xml",
    ]:
        content = icon_xml.read_text(encoding="utf-8")
        assert "@drawable/ic_launcher_background" in content, f"Bad background ref in {icon_xml}"
        assert "@drawable/ic_launcher_foreground" in content, f"Bad foreground ref in {icon_xml}"
        assert "@drawable/ic_launcher_monochrome" in content, f"Bad monochrome ref in {icon_xml}"

    print("Verified ZScan Android launcher icons, adaptive icons, and splash assets.")


def main() -> None:
    global ANDROID_APP, TARGET_RES, MANIFEST_PATH
    if len(sys.argv) > 1:
        custom_root = Path(sys.argv[1]).resolve()
        ANDROID_APP = custom_root / "app" / "src" / "main"
        TARGET_RES = ANDROID_APP / "res"
        MANIFEST_PATH = ANDROID_APP / "AndroidManifest.xml"

    copy_icons_and_splashes()
    patch_manifest()
    patch_strings()
    write_android12_splash_styles()
    verify_branding()


if __name__ == "__main__":
    main()
