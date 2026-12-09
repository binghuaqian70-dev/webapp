#!/bin/bash
###############################################################################
# 查询指定商品的商家名单
###############################################################################

PRODUCT_NAME="$1"

if [ -z "$PRODUCT_NAME" ]; then
    echo "❌ 错误：请提供商品名"
    echo "用法: $0 <商品名>"
    exit 1
fi

echo "🔍 查询商品: $PRODUCT_NAME"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

# 查询商家列表
echo "📋 正在查询商家名单..."
QUERY="SELECT DISTINCT company_name FROM products WHERE name = '$PRODUCT_NAME' ORDER BY company_name;"

npx wrangler d1 execute webapp-csv-import-production --remote --command="$QUERY" 2>/dev/null | grep -v "🌀" | grep -v "Executing" | tail -n +2

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

# 统计数量
COUNT_QUERY="SELECT COUNT(DISTINCT company_name) as count FROM products WHERE name = '$PRODUCT_NAME';"
COUNT=$(npx wrangler d1 execute webapp-csv-import-production --remote --command="$COUNT_QUERY" 2>/dev/null | grep -E "^[0-9]+$" | head -1)

echo "📊 商家总数: $COUNT 家"
echo ""
