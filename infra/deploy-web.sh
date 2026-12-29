#!/usr/bin/env bash
# Gera o site, envia ao S3 e limpa o cache do CloudFront.
set -euo pipefail
cd "$(dirname "$0")/.."
STACK=s3-file-share
export AWS_PROFILE="${AWS_PROFILE:-s3-file-share-deploy}"

output() {
  aws cloudformation describe-stacks --region us-east-1 --stack-name "$STACK" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text
}
BUCKET=$(output AppBucketName)
DIST_ID=$(output DistributionId)

npm run build --workspace=apps/web
aws s3 sync apps/web/dist/assets "s3://$BUCKET/assets" --cache-control "public, max-age=31536000, immutable"
aws s3 sync apps/web/dist "s3://$BUCKET" --exclude "assets/*" --cache-control "no-cache"
aws cloudfront create-invalidation --distribution-id "$DIST_ID" --paths "/*" --query Invalidation.Id --output text
echo "✓ Publicado em $(output AppUrl)"
