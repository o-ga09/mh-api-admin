# モバイルルール

## アーキテクチャ

Flutter + Provider パターン。Clean Architecture（domain / data / presentation の 3 層）を feature ごとに適用する。

```
lib/
├── main.dart
├── firebase_options.dart
├── app/                    アプリ全体の設定（認証, テーマ, ナビゲーション）
├── features/<name>/        ドメインごとの機能
│   ├── domain/
│   │   ├── entities/       エンティティ型定義
│   │   ├── repositories/   リポジトリインターフェース（抽象クラス）
│   │   └── usecases/       ユースケース（1クラス=1操作）
│   ├── data/
│   │   ├── repositories/   リポジトリ実装
│   │   └── datasources/    ローカル DB アクセス（sqflite）
│   └── presentation/
│       ├── pages/          画面 Widget
│       ├── providers/      ChangeNotifier Provider（状態管理）
│       └── widgets/        画面固有の部品 Widget
├── core/
│   ├── api/generated/      openapi-generator 生成 API クライアント（自動生成、手動編集禁止）
│   ├── theme/              アプリテーマ（app_theme.dart）
│   └── widgets/            共通 Widget（buttons, dialogs, grids など）
└── shared/
    └── widgets/            フィーチャー横断の共通 Widget
```

## 状態管理

- `ChangeNotifier` + `Provider` パッケージで状態管理する
- Provider はコンストラクタで UseCase を受け取る（直接リポジトリを持たない）
- UI からビジネスロジックを呼ぶときは `context.read<XxxProvider>().method()` を使う

```dart
// 正: Provider がコンストラクタで UseCase を受け取る
class TravelProvider with ChangeNotifier {
  final GetTravelsUseCase _getTravelsUseCase;
  TravelProvider({required GetTravelsUseCase getTravelsUseCase})
      : _getTravelsUseCase = getTravelsUseCase;
}

// 誤: Provider がリポジトリを直接持つ
class TravelProvider with ChangeNotifier {
  final TravelRepository _repository;
}
```

## ドメイン層のルール

- リポジトリは `domain/repositories/` に抽象クラスとして定義する
- 実装は `data/repositories/` に置く
- UseCase は 1 クラス = 1 操作（`GetTravelsUseCase`, `CreateTravelUseCase` など）
- UseCase の `call()` メソッドでリポジトリを呼ぶ

## API クライアント

- `lib/core/api/generated/` は `openapi-generator-cli` で自動生成。**手動編集禁止**
- `docs/api/document.yaml`（バックエンド側）を変更したら `make generate` で再生成する

```bash
make generate  # mobile/ ディレクトリで実行
```

## テスト

- テストフレームワーク: `flutter_test` + `mockito`
- テストファイルは `test/` 配下に置く（`lib/` のディレクトリ構造と対応させる）
- Widget テストは `testWidgets` + `WidgetTester` を使う
- モックは `mockito` で生成（`@GenerateMocks` アノテーション + `build_runner`）
- テスト名は日本語可

```dart
group('AppButton Widget Tests', () {
  testWidgets('ラベルテキストが表示される', (WidgetTester tester) async {
    await tester.pumpWidget(createTestWidget(label: 'Click me'));
    expect(find.text('Click me'), findsOneWidget);
  });
});
```

## 禁止事項

- `lib/core/api/generated/` を手動編集しない
- Provider 内で `BuildContext` を保持しない
- `StatefulWidget` を乱用しない。状態は Provider で管理する
