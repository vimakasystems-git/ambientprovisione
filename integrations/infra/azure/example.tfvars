subscription_id      = "00000000-0000-0000-0000-000000000000"
resource_group       = "rg-dev-pilot"
location             = "brazilsouth"
subnet_id            = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-dev-pilot/providers/Microsoft.Network/virtualNetworks/pilot/subnets/private"
image_id             = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-dev-pilot/providers/Microsoft.Compute/images/ubuntu-pilot"
name                 = "vimaka-lab01"
owner                = "owner-id"
expires_epoch        = 1800000000
os                   = "linux"
linux_ssh_public_key = "SUBSTITUA_PELA_CHAVE_PUBLICA"
# Para Windows, selecione uma imagem Windows, altere os e carregue TF_VAR_windows_admin_password como segredo.
