import { Card, CardContent } from "@/components/ui/card";
import { AlertCircle } from "lucide-react";

export default function NotFound() {
  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-muted/40">
      <Card className="w-full max-w-md mx-4">
        <CardContent className="pt-6">
          <div className="flex mb-4 gap-2">
            <AlertCircle className="h-8 w-8 text-red-500 dark:text-red-300 dark:text-red-300 dark:text-red-300" />
            <h1 className="text-2xl font-bold text-foreground">Página não encontrada</h1>
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            Esta rota não existe ou foi movida. Use o menu principal para continuar.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
